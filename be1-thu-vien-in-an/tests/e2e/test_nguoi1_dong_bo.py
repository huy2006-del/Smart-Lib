from unittest.mock import Mock

import pytest

from app.dinh_danh.data.nguoi_dung_repo import repo
from app.dinh_danh.domain.google import HoSoDanhBa
from app.dinh_danh.domain.ho_so import khoa_thu_cong
from app.dinh_danh.domain.xac_thuc import XacThucService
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
