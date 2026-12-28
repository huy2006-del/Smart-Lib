import pytest

from app.core.db import db
from app.in_an.domain import hoan_tien
from tests.e2e.ho_tro import dung_moi_truong


@pytest.mark.db
def test_hoan_tien_khoa_theo_ban_doc(monkeypatch):
    """Trong lúc kiểm hạn mức, giao dịch khác không lấy được khóa hoàn tiền của cùng bạn đọc."""
    dung_moi_truong()
    u = db.one("SELECT id FROM app_user WHERE student_code = '22510423'")
    khoa_duoc = []

    def gia_lap(job_id, amount, requested_by, approved_by=None, c=None):
        with db.engine.connect() as khac:
            khoa_duoc.append(
                khac.exec_driver_sql(f"SELECT pg_try_advisory_xact_lock(hashtext('refund:{u['id']}'))").scalar()
            )
        raise RuntimeError("dung o day")

    monkeypatch.setattr(hoan_tien, "_du_lieu", gia_lap)
    monkeypatch.setattr(db, "one", lambda *a, **k: {"user_id": u["id"]})
    with pytest.raises(RuntimeError):
        hoan_tien.ghi_nhan("00000000-0000-0000-0000-000000000000", None, "x", str(u["id"]))
    assert khoa_duoc == [False]
