"""Kiểm đồng ý xử lý dữ liệu ngay trước thao tác mượn/in.

Người 2, 3, 4: dùng dependencies=[Depends(yeu_cau_dong_y)] cho router
tự phục vụ. Tại quầy hoặc khi xử lý yêu cầu BE 2, gọi
kiem_tra_dong_y(session, user_id) với ID bạn đọc thực hiện giao dịch,
không dùng ID nhân viên hoặc token dịch vụ. BE 2 gọi qua API BE 1,
xử lý HTTP 403 CONSENT_REQUIRED nếu cần bạn đọc đồng ý lại.
"""

from typing import Annotated
from uuid import UUID

from fastapi import Depends
from sqlmodel import Session, col, select

from app.core.bao_mat import AuthUser, NguoiDung
from app.core.config import settings
from app.core.db import get_session
from app.core.loi import AppError
from app.dinh_danh.data.models import ConsentRecord


def da_dong_y(session: Session, user_id: str | UUID) -> bool:
    """Chỉ dùng để hiển thị quyền, không thay cho kiểm tra khi thực hiện thao tác."""
    return (
        session.exec(
            select(ConsentRecord.id).where(
                ConsentRecord.user_id == UUID(str(user_id)),
                ConsentRecord.consent_version == settings.CONSENT_VERSION,
                col(ConsentRecord.withdrawn_at).is_(None),
            )
        ).first()
        is not None
    )


def kiem_tra_dong_y(session: Session, user_id: str | UUID) -> None:
    """Kiểm tra trong session nghiệp vụ, không commit hay đóng session của bên gọi."""
    if not da_dong_y(session, user_id):
        raise AppError(
            403, "CONSENT_REQUIRED", "Bạn cần đồng ý điều khoản xử lý dữ liệu trước khi mượn sách hoặc in ấn"
        )


def yeu_cau_dong_y(u: NguoiDung, session: Annotated[Session, Depends(get_session)]) -> AuthUser:
    """Dùng u: AuthUser = Depends(yeu_cau_dong_y) ở endpoint của chính bạn đọc."""
    kiem_tra_dong_y(session, u.id)
    return u
