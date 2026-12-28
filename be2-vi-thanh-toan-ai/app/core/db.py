"""Kết nối PostgreSQL cho BE 2 (đồng bộ mô hình Db / atomic / advisory lock của BE 1)."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from decimal import Decimal
from typing import Any

from sqlalchemy import Connection, Engine, create_engine, text
from sqlmodel import Session

from app.core.config import settings

Row = dict[str, Any]


def _chuan(v: Any) -> Any:
    if isinstance(v, Decimal):
        return int(v) if v == v.to_integral_value() else float(v)
    return v


def _row(m: Any) -> Row:
    return {k: _chuan(v) for k, v in dict(m).items()}


class Db:
    """Chạy SQL tham số `:ten` an toàn, hỗ trợ transaction nguyên tử `atomic()` và `with_job_lock()`."""

    def __init__(self, engine: Engine) -> None:
        self.engine = engine
        self._current: ContextVar[Connection | None] = ContextVar("be2_transaction", default=None)

    def session(self) -> Session:
        conn = self._current.get()
        if conn is not None:
            return Session(conn, expire_on_commit=False, join_transaction_mode="create_savepoint")
        return Session(self.engine, expire_on_commit=False)

    @contextmanager
    def atomic(self) -> Iterator[Connection]:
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
        parent = self._current.get()
        if parent is not None:
            with parent.begin_nested():
                yield parent
            return
        with self.engine.begin() as conn:
            yield conn

    def with_job_lock(self, name: str, fn: Callable[[], Any]) -> bool:
        """Khóa định kỳ bằng PostgreSQL advisory lock để nhiều worker không chạy trùng job."""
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
