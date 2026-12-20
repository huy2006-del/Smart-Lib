"""Kết nối PostgreSQL.

- Bảng được khai báo bằng SQLModel (xem `models.py` của từng phần) và tạo bằng Alembic.
- CRUD đơn giản dùng `Session` của SQLModel (`get_session`).
- Đoạn nghiệp vụ cần khóa dòng (FOR UPDATE), cập nhật có điều kiện hoặc truy vấn gộp viết SQL qua `Db`
  để giữ đúng tính nguyên tử như BRD 10.3 yêu cầu (không mượn trùng, không trừ tiền hai lần).
"""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from decimal import Decimal
from typing import Any, TypeVar

from sqlalchemy import Connection, Engine, create_engine, text
from sqlmodel import Session

from app.core.config import settings

T = TypeVar("T")
Row = dict[str, Any]


def _chuan(v: Any) -> Any:
    # numeric(12,0) là tiền VND → int cho FE dễ dùng
    if isinstance(v, Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    return v


def _row(m: Any) -> Row:
    return {k: _chuan(v) for k, v in dict(m).items()}


class Db:
    """Chạy SQL có tham số dạng `:ten`. Không truyền `c` thì mỗi câu tự commit (như pool của bản NestJS)."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine
        self._current: ContextVar[Connection | None] = ContextVar("transaction", default=None)

    def session(self) -> Session:
        conn = self._current.get()
        if conn is not None:
            return Session(conn, expire_on_commit=False, join_transaction_mode="create_savepoint")
        return Session(self.engine, expire_on_commit=False)

    @contextmanager
    def atomic(self) -> Iterator[Connection]:
        """Chia sẻ kết nối trong lời gọi đồng bộ. Khôi phục context kể cả khi rollback."""
        with self.tx() as conn:
            token = self._current.set(conn)
            try:
                yield conn
            finally:
                self._current.reset(token)

    @contextmanager
    def _conn(self, c: Connection | None) -> Iterator[Connection]:
        if c is None:
            c = self._current.get()
        if c is not None:
            yield c
            return
        with self.engine.connect() as conn:
            conn = conn.execution_options(isolation_level="AUTOCOMMIT")
            yield conn

    def many(self, sql: str, params: dict[str, Any] | None = None, c: Connection | None = None) -> list[Row]:
        with self._conn(c) as conn:
            return [_row(r) for r in conn.execute(text(sql), params or {}).mappings().all()]

    def one(self, sql: str, params: dict[str, Any] | None = None, c: Connection | None = None) -> Row | None:
        with self._conn(c) as conn:
            r = conn.execute(text(sql), params or {}).mappings().first()
            return _row(r) if r is not None else None

    def exec(self, sql: str, params: dict[str, Any] | None = None, c: Connection | None = None) -> int:
        with self._conn(c) as conn:
            return conn.execute(text(sql), params or {}).rowcount or 0

    @contextmanager
    def tx(self) -> Iterator[Connection]:
        """Transaction: lỗi thì ROLLBACK."""
        parent = self._current.get()
        if parent is not None:
            with parent.begin_nested():
                yield parent
            return
        with self.engine.begin() as conn:
            yield conn

    def with_job_lock(self, name: str, fn: Callable[[], Any]) -> bool:
        """Job định kỳ chỉ chạy trên một máy chủ (pg advisory lock). Không lấy được khóa thì bỏ qua lượt."""
        with self.engine.connect() as conn:
            conn = conn.execution_options(isolation_level="AUTOCOMMIT")
            ok = conn.execute(text("SELECT pg_try_advisory_lock(hashtext(:n))"), {"n": name}).scalar()
            if not ok:
                return False
            try:
                fn()
            finally:
                conn.execute(text("SELECT pg_advisory_unlock(hashtext(:n))"), {"n": name})
            return True


engine = create_engine(settings.DATABASE_URL, pool_size=10, max_overflow=20, pool_pre_ping=True)
db = Db(engine)


def get_session() -> Iterator[Session]:
    with Session(engine) as s:
        yield s
