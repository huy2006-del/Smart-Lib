"""Phân quyền theo cơ sở, mạng, TOTP (RFC 6238)."""

import pytest
from cryptography.exceptions import InvalidTag

from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.mang import ip_trong_cidr
from app.dinh_danh.domain.totp import base32_giai, base32_ma, giai_ma, khoa_ma_hoa, kiem_tra_ma, ma_hoa, ma_tai_buoc

THU_THU = AuthUser(id="u", group="STAFF", role="LIBRARIAN", campus_ids=["cs1"])


def test_thu_thu_chi_thao_tac_co_so_minh() -> None:
    assert co_quyen_co_so(THU_THU, "cs1")
    assert not co_quyen_co_so(THU_THU, "cs2")


def test_quan_tri_thay_ca_5_co_so() -> None:
    assert co_quyen_co_so(AuthUser(id="u", group="STAFF", role="ADMIN"), "cs5")


def test_ban_doc_khong_co_quyen_nhan_su() -> None:
    assert not co_quyen_co_so(AuthUser(id="u", group="STAFF", role=None, campus_ids=["cs1"]), "cs1")


def test_ipv4_trong_cidr() -> None:
    assert ip_trong_cidr("10.1.4.22", "10.1.0.0/16")
    assert ip_trong_cidr("::ffff:10.1.4.22", "10.1.0.0/16")
    assert not ip_trong_cidr("10.2.0.1", "10.1.0.0/16")
    assert ip_trong_cidr("192.168.1.5", "192.168.1.5")


SECRET = base32_ma(b"12345678901234567890")  # bí mật mẫu của RFC


def test_base32() -> None:
    assert SECRET == "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"
    assert base32_giai(SECRET) == b"12345678901234567890"


def test_vector_rfc6238() -> None:
    assert ma_tai_buoc(SECRET, 59 // 30, 8) == "94287082"
    assert ma_tai_buoc(SECRET, 1111111109 // 30, 8) == "07081804"
    assert ma_tai_buoc(SECRET, 1234567890 // 30, 8) == "89005924"


def test_lech_mot_buoc_va_chan_dung_lai() -> None:
    now = 1_800_000_000.0
    step = int(now // 30)
    code = ma_tai_buoc(SECRET, step)
    assert kiem_tra_ma(SECRET, code, 0, now) == step
    assert kiem_tra_ma(SECRET, ma_tai_buoc(SECRET, step - 1), 0, now) == step - 1
    assert kiem_tra_ma(SECRET, code, step, now) is None  # đã dùng
    assert kiem_tra_ma(SECRET, ma_tai_buoc(SECRET, step - 3), 0, now) is None
    assert kiem_tra_ma(SECRET, "12ab56", 0, now) is None


def test_ma_hoa_bi_mat_aes_gcm() -> None:
    k = khoa_ma_hoa("dev-key")
    enc = ma_hoa(k, SECRET)
    assert SECRET not in enc
    assert giai_ma(k, enc) == SECRET
    with pytest.raises(InvalidTag):
        giai_ma(khoa_ma_hoa("khac"), enc)
