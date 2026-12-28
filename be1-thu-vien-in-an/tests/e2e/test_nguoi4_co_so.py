import pytest

from tests.e2e.ho_tro import dung_moi_truong, kiem


@pytest.mark.db
def test_thu_thu_khong_thay_dot_su_co_cua_co_so_khac():
    mt = dung_moi_truong()
    qt = mt.api(mt.dang_nhap_nhan_su("quantri@truong.edu.vn"))
    tt = mt.api(mt.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn"))
    cs2 = next(c for c in kiem(qt.get("/campuses"), 200).json() if c["code"] == "CS2")
    body = {"scope": "CAMPUS", "campus_id": cs2["id"], "reason": "Lỗi cổng thanh toán"}
    dot = kiem(qt.post("/admin/incidents", body), 201).json()

    assert kiem(tt.get("/admin/incidents"), 200).json() == []
    assert len(kiem(qt.get("/admin/incidents"), 200).json()) == 1
    kiem(tt.get(f"/admin/incidents/{dot['id']}/report"), 403)
    assert kiem(tt.get("/admin/print-jobs/stuck"), 200).json() == []
