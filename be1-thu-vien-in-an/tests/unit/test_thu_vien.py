"""Quy tắc mượn (BRD 4.3), SIP2 (mã hóa bản tin + adapter TCP với máy chủ giả), khung adapter phần mềm riêng."""

from __future__ import annotations

import socketserver
import threading
from collections.abc import Iterator
from dataclasses import replace
from datetime import datetime

import pytest

from app.thu_vien.data.tich_hop.phan_mem_rieng import PhanMemRiengAdapter
from app.thu_vien.data.tich_hop.sip2 import (
    BanTinSip2,
    CauHinhSip2,
    Sip2Adapter,
    checksum,
    doc_ban_tin,
    doc_han_tra,
    dong_goi,
    kiem_tra_checksum,
)
from app.thu_vien.data.tich_hop.thu_vien_ngoai import ThuVienNgoaiLoi
from app.thu_vien.domain.quy_tac_muon import (
    DuKienMuon,
    han_moi_khi_gia_han,
    han_tra,
    kiem_tra_gia_han,
    kiem_tra_muon,
    tinh_phat_tre,
)

SV = {"id": "p", "max_items": 6, "loan_days": 30, "max_renewals": 1, "renew_days": 15, "fine_per_day": 1000}
GOC = DuKienMuon(
    user_status="ACTIVE",
    policy=SV,
    open_loans=0,
    overdue_loans=0,
    unpaid_fines=0,
    block_on_unpaid_fines=False,
    copy_status="AVAILABLE",
    copy_campus_id="cs1",
    campus_id="cs1",
    held_for_user_id=None,
    user_id="u1",
)


def test_cho_muon_khi_du_dieu_kien() -> None:
    assert kiem_tra_muon(GOC) == []


@pytest.mark.parametrize(
    ("thay_doi", "ma"),
    [
        ({"open_loans": 6}, "MAX_ITEMS_REACHED"),
        ({"overdue_loans": 1}, "HAS_OVERDUE"),
        ({"policy": {**SV, "max_items": 0, "loan_days": 0}}, "IN_LIBRARY_USE_ONLY"),
        ({"campus_id": "cs2"}, "WRONG_CAMPUS"),
        ({"user_status": "LOCKED"}, "ACCOUNT_INACTIVE"),
        ({"copy_status": "ON_HOLD", "held_for_user_id": "u2"}, "RESERVED_FOR_OTHER"),
    ],
)
def test_chan_muon(thay_doi: dict, ma: str) -> None:
    assert ma in kiem_tra_muon(replace(GOC, **thay_doi))


def test_phat_chua_tra_chi_chan_khi_bat_cau_hinh() -> None:
    assert kiem_tra_muon(replace(GOC, unpaid_fines=1)) == []
    assert "HAS_UNPAID_FINES" in kiem_tra_muon(replace(GOC, unpaid_fines=1, block_on_unpaid_fines=True))


def test_sach_giu_cho_chinh_minh() -> None:
    assert kiem_tra_muon(replace(GOC, copy_status="ON_HOLD", held_for_user_id="u1")) == []


def test_han_tra_30_ngay() -> None:
    assert han_tra("2026-12-15", SV) == "2027-01-14"


GH = {
    "hom_nay": "2026-12-15",
    "han_tra": "2026-12-20",
    "da_tra": False,
    "so_lan_gia_han": 0,
    "policy": SV,
    "co_nguoi_dat_truoc": False,
}


def test_gia_han() -> None:
    assert kiem_tra_gia_han(**GH) is None
    assert han_moi_khi_gia_han("2026-12-20", SV) == "2027-01-04"
    assert kiem_tra_gia_han(**{**GH, "hom_nay": "2026-12-21"}) == "OVERDUE"
    assert kiem_tra_gia_han(**{**GH, "so_lan_gia_han": 1}) == "MAX_RENEWALS"
    assert kiem_tra_gia_han(**{**GH, "co_nguoi_dat_truoc": True}) == "HAS_RESERVATION"


def test_phat_tre_han() -> None:
    assert tinh_phat_tre("2026-12-12", "2026-12-15", 1000) == {"so_ngay_tre": 3, "so_tien": 3000}
    assert tinh_phat_tre("2026-12-15", "2026-12-15", 1000)["so_tien"] == 0


# ----- SIP2 -----


def test_sip2_checksum_theo_dac_ta_3m() -> None:
    assert checksum("9900302.00AY1AZ") == "FCA5"
    assert dong_goi("9900302.00", 1) == "9900302.00AY1AZFCA5"
    assert kiem_tra_checksum("9900302.00AY1AZFCA5")
    assert not kiem_tra_checksum("9900302.00AY1AZFCA6")


def test_sip2_doc_ban_tin_muon() -> None:
    raw = dong_goi(
        "121NNY20270105    101500AOUTH|AA22510423|AB0100500000|AJHọc máy cơ bản|AH20270204    235900|"
        "AFMượn thành công|",
        3,
    )
    b = doc_ban_tin(raw)
    assert b.code == "12"
    assert b.fixed[0] == "1"
    assert b.fields["AB"][0] == "0100500000"
    assert doc_han_tra(b.fields["AH"][0]) == "2027-02-04"
    assert b.fields["AY"][0] == "3"


def test_sip2_ban_tin_yeu_cau() -> None:
    c = CauHinhSip2(institution="UTH", location="CS1", user="u", password="p")
    d = datetime(2027, 1, 5, 10, 15, 0)
    assert (
        BanTinSip2.muon(c, "22510423", "0100500000", d)
        == "11NN20270105    10150020270105    101500AOUTH|AA22510423|AB0100500000|AC|BON|BIN|"
    )
    assert BanTinSip2.ban_doc(c, "22510423", d)[: 2 + 3 + 18 + 10] == "6300120270105    101500   Y      "


class _May(socketserver.StreamRequestHandler):
    """Máy chủ SIP2 giả: đủ để kiểm tra adapter TCP, đăng nhập, mượn, trả, phí."""

    nhan: list[str] = []

    def handle(self) -> None:
        buf = b""
        while True:
            chunk = self.request.recv(4096)
            if not chunk:
                return
            buf += chunk
            while b"\r" in buf:
                msg_b, buf = buf.split(b"\r", 1)
                msg = msg_b.decode()
                _May.nhan.append(msg)
                code, date = msg[:2], "20270105    101500"
                reply = {
                    "93": "940" if "COsai|" in msg else "941",
                    "11": (
                        f"120NNN{date}AOUTH|AA1|AB999|AFSách đang có người đặt|"
                        if "AB999|" in msg
                        else f"121NNY{date}AOUTH|AA1|AB1|AJSách A|AH20270204    235900|"
                    ),
                    "09": f"101YNN{date}AOUTH|AB1|AJSách A|",
                    "29": f"301NNN{date}AOUTH|AH2027-03-01|",
                    "63": f"64              001{date}000000000000000000000000AOUTH|AA1|AENguyễn|BLY|BV12000|",
                    "37": f"38Y{date}AOUTH|AA1|",
                }.get(code, "96")
                self.request.sendall((dong_goi(reply, 0) + "\r").encode())


@pytest.fixture(scope="module")
def may_sip2() -> Iterator[int]:
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), _May)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield srv.server_address[1]
    srv.shutdown()
    srv.server_close()


def _adapter(port: int, password: str = "pw") -> Sip2Adapter:
    return Sip2Adapter(
        CauHinhSip2(
            host="127.0.0.1",
            port=port,
            timeout_ms=2000,
            institution="UTH",
            location="CS1",
            user="sc",
            password=password,
        )
    )


def test_sip2_dang_nhap_roi_muon(may_sip2: int) -> None:
    r = _adapter(may_sip2).muon("22510423", "0100500000")
    assert (r.ok, r.due_date, r.title_name) == (True, "2027-02-04", "Sách A")
    assert any(m.startswith("9300CNsc|COpw|") for m in _May.nhan)


def test_sip2_bi_tu_choi(may_sip2: int) -> None:
    r = _adapter(may_sip2).muon("22510423", "999")
    assert r.ok is False
    assert r.message == "Sách đang có người đặt"


def test_sip2_tra_gia_han_phi(may_sip2: int) -> None:
    a = _adapter(may_sip2)
    assert a.tra("1").ok
    assert a.gia_han("1", "1").due_date == "2027-03-01"
    bd = a.ban_doc("1")
    assert (bd.valid, bd.blocked, bd.fee_amount) == (True, False, 12000)
    assert a.ghi_nhan_tra_phi("1", 12000, "pay_1").ok


def test_sip2_sai_mat_khau(may_sip2: int) -> None:
    with pytest.raises(ThuVienNgoaiLoi, match="đăng nhập"):
        _adapter(may_sip2, "sai").tra("1")


def test_sip2_may_chu_khong_phan_hoi() -> None:
    a = Sip2Adapter(CauHinhSip2(host="127.0.0.1", port=1, timeout_ms=500, institution="UTH", location="CS1"))
    with pytest.raises(ThuVienNgoaiLoi, match="SIP2"):
        a.tra("1")


def test_phan_mem_rieng_adapter(monkeypatch: pytest.MonkeyPatch) -> None:
    """ILS_MODE=CUSTOM: thiếu URL thì báo lỗi rõ ràng; đủ cấu hình thì gọi đủ 6 hàm và bắt lỗi 5xx."""
    with pytest.raises(ThuVienNgoaiLoi, match="ILS_CUSTOM_BASE_URL"):
        PhanMemRiengAdapter("", "")

    a = PhanMemRiengAdapter("http://ils.test", "tok")
    assert a.mode == "CUSTOM"
    fail = False

    class _Resp:
        def __init__(self, status_code: int, data: dict[str, object]) -> None:
            self.status_code = status_code
            self.is_success = 200 <= status_code < 300
            self.content = b"{}"
            self._data = data

        def json(self) -> dict[str, object]:
            return self._data

    class _Client:
        def __init__(self, **_: object) -> None:
            pass

        def __enter__(self) -> object:
            return self

        def __exit__(self, *_: object) -> None:
            pass

        def request(self, method: str, url: str, **_: object) -> _Resp:
            if fail:
                return _Resp(503, {})
            if url.endswith("/borrow"):
                return _Resp(200, {"ok": True, "due_date": "2026-12-31", "title_name": "Mạng máy tính"})
            if url.endswith(("/return", "/renew", "/fee-payments")):
                return _Resp(200, {"ok": True})
            if "/items/" in url:
                return _Resp(200, {"found": True, "title_name": "Mạng máy tính", "circulation_status": "AVAILABLE"})
            return _Resp(200, {"valid": True, "blocked": False, "fee_amount": 5000})

    monkeypatch.setattr("app.thu_vien.data.tich_hop.phan_mem_rieng.httpx.Client", _Client)
    assert a.muon("22510423", "0100500000").due_date == "2026-12-31"
    assert a.tra("0100500000").ok is True
    assert a.gia_han("22510423", "0100500000").ok is True
    assert a.ban_sach("0100500000").found is True
    assert a.ban_doc("22510423").fee_amount == 5000
    assert a.ghi_nhan_tra_phi("22510423", 5000, "txn-1").ok is True

    fail = True
    with pytest.raises(ThuVienNgoaiLoi, match="503"):
        a.muon("22510423", "0100500000")
