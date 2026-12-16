"""Tích hợp phần mềm thư viện của trường (ILS_MODE khác NONE) với bản giả thay cho máy chủ SIP2 thật."""

from __future__ import annotations

from typing import Any

import pytest

from app.core.db import db
from app.thu_vien.data.tich_hop import dat_thu_vien_ngoai
from app.thu_vien.data.tich_hop.thu_vien_ngoai import (
    KetQuaLuuThong,
    ThongTinBanDocNgoai,
    ThongTinBanSachNgoai,
    ThuVienNgoaiLoi,
)
from tests.e2e.ho_tro import MoiTruong, dung_moi_truong, kiem

pytestmark = pytest.mark.db


class PhanMemThuVienGia:
    """Phần mềm thư viện giả (thay cho máy chủ SIP2 thật)."""

    mode = "SIP2"

    def __init__(self) -> None:
        self.dang_muon: dict[str, str] = {}  # barcode → patron
        self.phi: dict[str, int] = {}
        self.da_thu: list[dict[str, Any]] = []
        self.sap = False

    def _kt(self) -> None:
        if self.sap:
            raise ThuVienNgoaiLoi("mất kết nối")

    def muon(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        self._kt()
        if barcode == "ILS-CHAN":
            return KetQuaLuuThong(ok=False, message="Bạn đọc đang bị khóa trên phần mềm thư viện")
        if barcode in self.dang_muon:
            return KetQuaLuuThong(ok=False, message="Sách đang được mượn")
        self.dang_muon[barcode] = patron_id
        return KetQuaLuuThong(ok=True, due_date="2027-02-20", title_name="Sách từ ILS")

    def tra(self, barcode: str) -> KetQuaLuuThong:
        self._kt()
        return KetQuaLuuThong(ok=self.dang_muon.pop(barcode, None) is not None)

    def gia_han(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        self._kt()
        return KetQuaLuuThong(ok=True, due_date="2027-03-20")

    def ban_sach(self, barcode: str) -> ThongTinBanSachNgoai:
        self._kt()
        if barcode.startswith("ILS-"):
            return ThongTinBanSachNgoai(found=True, title_name=f"Sách {barcode}")
        return ThongTinBanSachNgoai(found=False)

    def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai:
        self._kt()
        return ThongTinBanDocNgoai(valid=True, blocked=False, fee_amount=self.phi.get(patron_id, 0))

    def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
        self._kt()
        self.da_thu.append({"patron": patron_id, "amount": amount, "txn_id": txn_id})
        self.phi[patron_id] = max(0, self.phi.get(patron_id, 0) - amount)
        return KetQuaLuuThong(ok=True)


S: dict[str, Any] = {}


@pytest.fixture(scope="module")
def mt() -> Any:
    ils = PhanMemThuVienGia()
    m = dung_moi_truong(ils)
    S["ils"] = ils
    S["cs1"] = str(db.one("SELECT id FROM campus WHERE code = 'CS1'")["id"])  # type: ignore[index]
    S["sv"] = m.dang_nhap("anh.nm22@truong.edu.vn")
    kiem(m.api(S["sv"]).post("/me/consents", {"consent_version": "2026-09"}), 201)
    S["thu_thu"] = m.dang_nhap_nhan_su("thuthu.cs1@truong.edu.vn")
    yield m
    dat_thu_vien_ngoai(None)


def test_tu_muon_theo_han_cua_ils(mt: MoiTruong) -> None:
    r = kiem(mt.api(S["sv"]).post("/loans", {"barcode": "ILS-0001", "campus_id": S["cs1"]}, idem="ils-1"), 201).json()
    assert str(r["loan"]["due_date"]) == "2027-02-20"
    assert r["title_name"] == "Sách ILS-0001"
    assert S["ils"].dang_muon["ILS-0001"] == "22510423"
    S["loan_id"] = r["loan"]["id"]


def test_ils_tu_choi_va_mat_ket_noi(mt: MoiTruong) -> None:
    db.exec("INSERT INTO title (name) VALUES ('Sách chặn')")
    db.exec(
        "INSERT INTO copy (title_id, barcode, campus_id) SELECT id, 'ILS-CHAN', :c FROM title WHERE name = 'Sách chặn'",
        {"c": S["cs1"]},
    )
    sv = mt.api(S["sv"])
    r = kiem(sv.post("/loans", {"barcode": "ILS-CHAN", "campus_id": S["cs1"]}, idem="ils-2"), 422).json()
    assert r["code"] == "ILS_REJECTED"
    assert "bị khóa" in r["message"]
    S["ils"].sap = True
    assert (
        kiem(sv.post("/loans", {"barcode": "ILS-0002", "campus_id": S["cs1"]}, idem="ils-3"), 503).json()["code"]
        == "ILS_UNAVAILABLE"
    )
    S["ils"].sap = False


def test_gia_han_va_tra(mt: MoiTruong) -> None:
    sv = mt.api(S["sv"])
    assert str(kiem(sv.post(f"/loans/{S['loan_id']}/renew"), 201).json()["due_date"]) == "2027-03-20"
    t = kiem(sv.post("/returns", {"barcode": "ILS-0001", "campus_id": S["cs1"]}, idem="ils-4"), 201).json()
    assert t["fine_amount"] == 0
    assert "ILS-0001" not in S["ils"].dang_muon


def test_quay_bien_muc_dat_truoc_lam_tren_ils(mt: MoiTruong) -> None:
    tt = mt.api(S["thu_thu"])
    r = kiem(tt.post("/counter/loans", {"reader": "22510423", "barcode": "ILS-0001", "campus_id": S["cs1"]}), 409)
    assert r.json()["code"] == "MANAGED_BY_ILS"
    kiem(tt.post("/admin/titles", {"name": "X"}), 409)
    title = db.one("SELECT id FROM title LIMIT 1")
    kiem(mt.api(S["sv"]).post("/reservations", {"title_id": str(title["id"]), "pickup_campus_id": S["cs1"]}), 409)  # type: ignore[index]


def test_phi_phat_tu_ils(mt: MoiTruong) -> None:
    sv = mt.api(S["sv"])
    S["ils"].phi["22510423"] = 12_000
    f = kiem(sv.get("/me/fines?status=UNPAID"), 200).json()
    assert len(f) == 1
    assert f[0]["fine_type"] == "ILS_BALANCE" and f[0]["amount"] == 12_000
    p = kiem(sv.post(f"/fines/{f[0]['id']}/pay", idem="ils-phat"), 201).json()
    ref = p["payment"]["payment_ref"]
    kiem(
        mt.noi_bo().post(f"/internal/payments/fines/{f[0]['id']}/succeeded", {"payment_ref": ref, "amount": 12_000}),
        200,
    )
    assert S["ils"].da_thu == [{"patron": "22510423", "amount": 12_000, "txn_id": ref}]
    assert db.one("SELECT ils_sync FROM fine WHERE id = :id", {"id": f[0]["id"]})["ils_sync"] == "DONE"  # type: ignore[index]
    assert sv.get("/me/fines?status=UNPAID").json() == []
