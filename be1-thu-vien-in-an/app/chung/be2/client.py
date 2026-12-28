"""Hợp đồng gọi sang BE 2 (giá, thanh toán, ví, máy in, audit).

Hai bên tham chiếu nhau bằng mã (user_id, print_job_id, fine_id), không khóa ngoại xuyên DB.
Mọi lệnh làm thay đổi tiền gửi Idempotency-Key để gọi lại không bị trừ hai lần.
Tên trường dùng camelCase giống bản NestJS để BE 2 không phải đổi hợp đồng.
"""

from __future__ import annotations

from typing import Any, Protocol, TypedDict


class Be2Error(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


class BaoGiaKetQua(TypedDict):
    priceSnapshotId: str
    unitPrice: int
    total: int  # tổng tiền phần paidSheets


class MayIn(TypedDict):
    """Máy in do BE 2 quản lý (agent + adapter theo hãng)."""

    printerId: str
    campusId: str
    name: str
    status: str  # READY, BUSY, ERROR, OFFLINE, DISABLED
    supportsColor: bool
    supportsA3: bool


class PhieuThanhToan(TypedDict):
    paymentRef: str
    payUrl: str | None  # link mở app MoMo hoặc trang thanh toán
    qrContent: str | None  # nội dung VietQR
    expiresAt: str


class Be2Client(Protocol):
    def xuat_du_lieu(self, user_id: str) -> dict[str, Any]: ...

    def an_danh(self, user_id: str, actor_id: str | None, reason: str) -> None: ...

    def bao_gia(
        self, *, userId: str, userGroup: str, paperSize: str, color: str, duplex: bool, freeSheets: int, paidSheets: int
    ) -> BaoGiaKetQua: ...

    # ----- Thu theo từng lệnh (PAYMENT_MODE=PER_JOB, mặc định) -----
    def tao_thanh_toan(
        self, *, userId: str, refType: str, refId: str, amount: int, description: str, idempotencyKey: str
    ) -> PhieuThanhToan: ...

    def hoan_tien(self, *, paymentRef: str, amount: int, reason: str, idempotencyKey: str) -> dict[str, str]: ...

    # ----- Ví nội bộ (PAYMENT_MODE=WALLET, khi có giấy phép NHNN) -----
    def giu_tien(
        self, *, userId: str, refType: str, refId: str, amount: int, idempotencyKey: str
    ) -> dict[str, str]: ...

    def tru_tien(self, hold_ref: str, amount: int, idempotency_key: str) -> None: ...

    def nha_tien(self, hold_ref: str, idempotency_key: str) -> None: ...

    def thu_phat(self, *, userId: str, fineId: str, amount: int, idempotencyKey: str) -> dict[str, str]: ...

    # ----- Cổng máy in (agent thuộc BE 2) -----
    def tra_cuu_may_in(self, ma_qr: str) -> MayIn | None: ...

    def gui_lenh_toi_may(
        self,
        *,
        printerId: str,
        jobId: str,
        jobCode: str,
        downloadUrl: str,
        sheets: int,
        options: dict[str, Any],
        idempotencyKey: str,
    ) -> dict[str, str]: ...

    # Ghi nhật ký thao tác nhạy cảm (audit_log ở BE 2). Lỗi không được làm hỏng nghiệp vụ.
    def ghi_audit(
        self,
        *,
        actorId: str | None,
        action: str,
        targetType: str,
        targetId: str,
        before: Any = None,
        after: Any = None,
        ip: str | None = None,
    ) -> None: ...
