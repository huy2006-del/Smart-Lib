"""Truy vấn người dùng / nhân sự bằng SQLModel."""

from __future__ import annotations

import uuid
from typing import Any

from sqlmodel import Session, col, select

from app.core.config import settings
from app.core.db import engine
from app.core.dong_y import da_dong_y
from app.dinh_danh.data.models import AppUser, CardMapping, StaffAccount, StaffCampusScope, StaffMfa


def _uid(v: Any) -> uuid.UUID:
    return v if isinstance(v, uuid.UUID) else uuid.UUID(str(v))


def user_dict(u: AppUser | None) -> dict[str, Any] | None:
    return u.model_dump() if u else None


class NguoiDungRepo:
    def __init__(self, s: Session | None = None) -> None:
        self._s = s

    def _session(self) -> Session:
        return self._s or Session(engine, expire_on_commit=False)

    def theo_id(self, id: Any) -> AppUser | None:
        with self._session() as s:
            return s.get(AppUser, _uid(id))

    def theo_google_sub(self, sub: str) -> AppUser | None:
        with self._session() as s:
            return s.exec(select(AppUser).where(AppUser.google_subject == sub)).first()

    def theo_email(self, email: str) -> AppUser | None:
        with self._session() as s:
            return s.exec(select(AppUser).where(AppUser.email == email.lower())).first()

    def theo_ma_so(self, code: str) -> AppUser | None:
        with self._session() as s:
            return s.exec(select(AppUser).where(AppUser.student_code == code)).first()

    def theo_the(self, card_value: str) -> AppUser | None:
        """Tra theo mã thẻ từ / NFC / mã vạch đang hoạt động."""
        with self._session() as s:
            return s.exec(
                select(AppUser)
                .join(CardMapping, col(CardMapping.user_id) == col(AppUser.id))
                .where(CardMapping.card_value == card_value, col(CardMapping.active).is_(True))
            ).first()

    def theo_ma_so_hoac_the(self, v: str) -> AppUser | None:
        return self.theo_ma_so(v) or self.theo_the(v)

    def tao(self, **f: Any) -> AppUser:
        f["email"] = f["email"].lower()
        u = AppUser(**{k: v for k, v in f.items() if v is not None})
        with self._session() as s:
            s.add(u)
            s.commit()
            s.refresh(u)
            return u

    def cap_nhat(self, id: Any, *, dong_bo: bool = False, **f: Any) -> AppUser | None:
        with self._session() as s:
            u = s.get(AppUser, _uid(id), with_for_update=dong_bo)
            if not u:
                return None
            # Google có thể trả về sau khi thủ thư vừa khóa hoặc xóa dữ liệu.
            if dong_bo:
                if u.status == "ANONYMIZED":
                    return u
                if u.manually_locked:
                    f.pop("status", None)
                    f.pop("inactive_since", None)
            for k, v in f.items():
                setattr(u, k, v)
            s.add(u)
            s.commit()
            s.refresh(u)
            return u

    def nhan_su(self, user_id: Any) -> dict[str, Any] | None:
        with self._session() as s:
            st = s.get(StaffAccount, _uid(user_id))
            if not st:
                return None
            cps = s.exec(select(StaffCampusScope.campus_id).where(StaffCampusScope.user_id == st.user_id)).all()
            return {**st.model_dump(), "campus_ids": [str(c) for c in cps]}

    def da_dong_y(self, user_id: Any, version: str) -> bool:
        """Giữ chữ ký cũ cho module thư viện."""
        with self._session() as s:
            return version == settings.CONSENT_VERSION and da_dong_y(s, user_id)

    def da_bat_2fa(self, user_id: Any) -> bool:
        with self._session() as s:
            m = s.get(StaffMfa, _uid(user_id))
            return bool(m and m.enabled_at)


repo = NguoiDungRepo()
