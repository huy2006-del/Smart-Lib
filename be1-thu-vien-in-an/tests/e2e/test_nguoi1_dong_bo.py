from unittest.mock import Mock

import pytest

from app.core.config import settings
from app.core.db import db
from app.dinh_danh.data.nguoi_dung_repo import repo
from app.dinh_danh.domain.google import HoSoDanhBa
from app.dinh_danh.domain.ho_so import khoa_thu_cong
from app.dinh_danh.domain.xac_thuc import XacThucService, job_05, xac_thuc
from tests.e2e.ho_tro import dung_moi_truong

pytestmark = pytest.mark.db


def test_giu_khoa_thu_cong_du_ho_so_doc_truoc_khi_khoa():
    dung_moi_truong()
    user = repo.theo_email("anh.nm22@truong.edu.vn")
    directory = Mock()
    directory.lay_ho_so.return_value = HoSoDanhBa(full_name="Tên mới")
    service = XacThucService(danh_ba=directory)
    khoa_thu_cong(str(user.id), True)
    updated = service._dong_bo_ho_so(user)
    assert updated.status == "LOCKED" and updated.manually_locked and updated.inactive_since
    assert updated.full_name == "Tên mới"
    khoa_thu_cong(str(user.id), False)
    directory.lay_ho_so.return_value = HoSoDanhBa(graduated=True)
    updated = service._dong_bo_ho_so(user)
    assert updated.status == "GRADUATED" and not updated.manually_locked


@pytest.mark.parametrize("size", [1, 2])
def test_job_05_cach_ly_loi_va_bo_qua_ho_so_moi(monkeypatch, size):
    monkeypatch.setattr(settings, "GOOGLE_SYNC_BATCH_SIZE", size)
    dung_moi_truong()
    db.exec("UPDATE app_user SET google_subject=NULL")
    db.exec("""UPDATE app_user SET google_subject=student_code,
        last_synced_at=CASE WHEN student_code='22510423' THEN NULL ELSE now()-interval '2 days' END
        WHERE student_code IN ('22510423','23510001')""")
    directory = Mock()
    directory.lay_ho_so.side_effect = [ValueError(), HoSoDanhBa(full_name="Đã đồng bộ"), ValueError()]
    monkeypatch.setattr(xac_thuc, "danh_ba", directory)
    job_05()
    if size == 1:
        assert directory.lay_ho_so.call_count == 1
        assert repo.theo_ma_so("22510423").last_synced_at is None
        job_05()
    user = repo.theo_ma_so("23510001")
    assert user.full_name == "Đã đồng bộ" and user.last_synced_at
    job_05()
    assert directory.lay_ho_so.call_count == 3
    assert repo.theo_ma_so("23510001").last_synced_at == user.last_synced_at
