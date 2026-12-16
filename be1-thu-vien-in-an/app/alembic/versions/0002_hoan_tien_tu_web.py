"""Hoàn tiền in lỗi từ web quản trị: theo dõi việc chuyển tiền sang BE 2.

transfer_status:
  BY_BE2   BE 2 tự chuyển tiền (luồng /internal/print-jobs/{id}/refunds, hoặc ví nội bộ)
  PENDING  BE 1 cần nhờ BE 2 hoàn về nguồn thanh toán (thủ thư / quản trị ghi nhận trên web), job gọi lại khi lỗi
  DONE     BE 2 đã nhận lệnh hoàn
  NONE     không có tiền cần chuyển (chỉ hoàn tờ miễn phí)

Revision ID: 0002_hoan_tien_tu_web
Revises: 0001_khoi_tao
Create Date: 2026-12-16
"""

import sqlalchemy as sa
from alembic import op

revision = "0002_hoan_tien_tu_web"
down_revision = "0001_khoi_tao"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "print_refund", sa.Column("transfer_status", sa.String(10), nullable=False, server_default="BY_BE2")
    )
    op.add_column("print_refund", sa.Column("transfer_attempts", sa.Integer(), nullable=False, server_default="0"))
    op.create_check_constraint(
        "print_refund_transfer_status_check",
        "print_refund",
        "transfer_status IN ('BY_BE2','PENDING','DONE','NONE')",
    )


def downgrade() -> None:
    op.drop_constraint("print_refund_transfer_status_check", "print_refund")
    op.drop_column("print_refund", "transfer_attempts")
    op.drop_column("print_refund", "transfer_status")
