"""SIP2 (3M Standard Interchange Protocol v2.00): mã hóa / giải mã bản tin (hàm thuần) và adapter TCP.

Bản tin: mã 2 số + phần cố định + các trường "XX<giá trị>|", kết thúc bằng AY<số thứ tự>AZ<checksum> và \\r.
SIP2 không mã hóa: chạy trong VPN / mạng nội bộ hoặc qua stunnel tới máy chủ phần mềm thư viện.
"""

from __future__ import annotations

import re
import socket
from dataclasses import dataclass, field
from datetime import datetime

from app.thu_vien.data.tich_hop.thu_vien_ngoai import (
    KetQuaLuuThong,
    ThongTinBanDocNgoai,
    ThongTinBanSachNgoai,
    ThuVienNgoaiLoi,
)


def _enc(e: str) -> str:
    return "utf-8" if e == "utf8" else "latin-1"


def ngay_sip2(d: datetime | None = None) -> str:
    """YYYYMMDDZZZZHHMMSS (ZZZZ = 4 khoảng trắng: giờ địa phương)."""
    d = d or datetime.now()
    return d.strftime("%Y%m%d") + "    " + d.strftime("%H%M%S")


def checksum(s: str, enc: str = "utf8") -> str:
    """Tổng các byte, lấy bù hai 16 bit, 4 chữ số hex in hoa."""
    total = sum(s.encode(_enc(enc)))
    return format((-total) & 0xFFFF, "04X")


def dong_goi(body: str, seq: int, enc: str = "utf8") -> str:
    s = f"{body}AY{seq % 10}AZ"
    return s + checksum(s, enc)


def kiem_tra_checksum(raw: str, enc: str = "utf8") -> bool:
    i = raw.rfind("AZ")
    if i < 0:
        return True  # máy chủ tắt checksum
    return checksum(raw[: i + 2], enc) == raw[i + 2 : i + 6].upper()


DO_DAI_CO_DINH = {"94": 1, "98": 34, "24": 35, "64": 59, "12": 22, "10": 22, "30": 22, "18": 24, "38": 19, "96": 0}


@dataclass
class BanTin:
    code: str
    fixed: str
    fields: dict[str, list[str]] = field(default_factory=dict)


def doc_ban_tin(raw: str) -> BanTin:
    s = raw.rstrip("\r\n")
    code = s[:2]
    n = DO_DAI_CO_DINH.get(code, 0)
    b = BanTin(code=code, fixed=s[2 : 2 + n])
    for part in s[2 + n :].split("|"):
        if len(part) < 2:
            continue
        m = re.fullmatch(r"AY(\d)AZ([0-9A-Fa-f]{4})", part)
        if m:  # phần cuối có thể là AY<n>AZ<xxxx> dính liền
            b.fields.setdefault("AY", []).append(m.group(1))
            b.fields.setdefault("AZ", []).append(m.group(2))
            continue
        b.fields.setdefault(part[:2], []).append(part[2:])
    return b


def truong(b: BanTin, id: str) -> str | None:
    v = b.fields.get(id)
    return v[0] if v else None


def doc_han_tra(v: str | None) -> str | None:
    """Hạn trả AH thường là ngày SIP2 hoặc YYYY-MM-DD tùy phần mềm. Lấy 8 chữ số đầu nếu có."""
    if not v:
        return None
    m = re.match(r"^(\d{4})-?(\d{2})-?(\d{2})", v.strip())
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}" if m else None


@dataclass
class CauHinhSip2:
    institution: str = ""
    location: str = ""
    user: str = ""
    password: str = ""
    host: str = ""
    port: int = 6001
    timeout_ms: int = 5000
    encoding: str = "utf8"


class BanTinSip2:
    @staticmethod
    def dang_nhap(c: CauHinhSip2) -> str:
        return f"9300CN{c.user}|CO{c.password}|CP{c.location}|"

    @staticmethod
    def muon(c: CauHinhSip2, patron: str, item: str, now: datetime | None = None) -> str:
        t = ngay_sip2(now)
        return f"11NN{t}{t}AO{c.institution}|AA{patron}|AB{item}|AC|BON|BIN|"

    @staticmethod
    def tra(c: CauHinhSip2, item: str, now: datetime | None = None) -> str:
        t = ngay_sip2(now)
        return f"09N{t}{t}AP{c.location}|AO{c.institution}|AB{item}|AC|BIN|"

    @staticmethod
    def gia_han(c: CauHinhSip2, patron: str, item: str, now: datetime | None = None) -> str:
        t = ngay_sip2(now)
        return f"29NN{t}{t}AO{c.institution}|AA{patron}|AB{item}|BON|"

    @staticmethod
    def ban_sach(c: CauHinhSip2, item: str, now: datetime | None = None) -> str:
        return f"17{ngay_sip2(now)}AO{c.institution}|AB{item}|"

    @staticmethod
    def ban_doc(c: CauHinhSip2, patron: str, now: datetime | None = None) -> str:
        return f"63001{ngay_sip2(now)}   Y      AO{c.institution}|AA{patron}|"

    @staticmethod
    def tra_phi(c: CauHinhSip2, patron: str, amount: int, txn_id: str, now: datetime | None = None) -> str:
        return f"37{ngay_sip2(now)}0102VNDBV{amount}|AO{c.institution}|AA{patron}|BK{txn_id}|"


class Sip2Adapter:
    """Mỗi thao tác mở một kết nối TCP, đăng nhập (93) nếu có tài khoản, gửi một bản tin, đóng."""

    mode = "SIP2"

    def __init__(self, c: CauHinhSip2) -> None:
        self.c = c
        self.seq = 0

    def _gui_nhieu(self, bodies: list[str]) -> list[BanTin]:
        enc = _enc(self.c.encoding)
        out: list[BanTin] = []
        try:
            with socket.create_connection((self.c.host, self.c.port), timeout=self.c.timeout_ms / 1000) as sock:
                buf = b""
                for body in bodies:
                    sock.sendall((dong_goi(body, self.seq, self.c.encoding) + "\r").encode(enc))
                    self.seq += 1
                    # Ghép theo byte rồi mới giải mã, tránh cắt đôi ký tự UTF-8 giữa hai gói TCP
                    while b"\r" not in buf:
                        chunk = sock.recv(4096)
                        if not chunk:
                            raise ThuVienNgoaiLoi("SIP2 máy chủ đóng kết nối")
                        buf += chunk
                    raw_b, buf = buf.split(b"\r", 1)
                    raw = raw_b.decode(enc)
                    if not kiem_tra_checksum(raw, self.c.encoding):
                        raise ThuVienNgoaiLoi("SIP2 sai checksum")
                    out.append(doc_ban_tin(raw))
        except TimeoutError:
            raise ThuVienNgoaiLoi("SIP2 quá thời gian chờ")
        except OSError as e:
            raise ThuVienNgoaiLoi(f"SIP2 lỗi kết nối: {e}")
        return out

    def _gui(self, body: str) -> BanTin:
        ds = [BanTinSip2.dang_nhap(self.c), body] if self.c.user else [body]
        res = self._gui_nhieu(ds)
        if self.c.user and res[0].fixed != "1":
            raise ThuVienNgoaiLoi("SIP2 đăng nhập thất bại")
        return res[-1]

    def muon(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        r = self._gui(BanTinSip2.muon(self.c, patron_id, barcode))
        return KetQuaLuuThong(
            ok=r.fixed[:1] == "1",
            due_date=doc_han_tra(truong(r, "AH")),
            title_name=truong(r, "AJ"),
            message=truong(r, "AF"),
            external_ref=truong(r, "BK"),
        )

    def tra(self, barcode: str) -> KetQuaLuuThong:
        r = self._gui(BanTinSip2.tra(self.c, barcode))
        return KetQuaLuuThong(ok=r.fixed[:1] == "1", title_name=truong(r, "AJ"), message=truong(r, "AF"))

    def gia_han(self, patron_id: str, barcode: str) -> KetQuaLuuThong:
        r = self._gui(BanTinSip2.gia_han(self.c, patron_id, barcode))
        return KetQuaLuuThong(
            ok=r.fixed[:1] == "1",
            due_date=doc_han_tra(truong(r, "AH")),
            title_name=truong(r, "AJ"),
            message=truong(r, "AF"),
        )

    def ban_sach(self, barcode: str) -> ThongTinBanSachNgoai:
        r = self._gui(BanTinSip2.ban_sach(self.c, barcode))
        title = truong(r, "AJ")
        # 01 = khác, 13 = mất/không rõ. Không có tên sách coi như không tìm thấy
        return ThongTinBanSachNgoai(
            found=bool(title), title_name=title, circulation_status=r.fixed[:2], due_date=doc_han_tra(truong(r, "AH"))
        )

    def ban_doc(self, patron_id: str) -> ThongTinBanDocNgoai:
        r = self._gui(BanTinSip2.ban_doc(self.c, patron_id))
        status = r.fixed[:14]
        try:
            fee = round(float((truong(r, "BV") or "0").replace(",", ".")))
        except ValueError:
            fee = 0
        return ThongTinBanDocNgoai(
            valid=truong(r, "BL") != "N", blocked=status[:1] == "Y", fee_amount=fee, message=truong(r, "AF")
        )

    def ghi_nhan_tra_phi(self, patron_id: str, amount: int, txn_id: str) -> KetQuaLuuThong:
        r = self._gui(BanTinSip2.tra_phi(self.c, patron_id, amount, txn_id))
        return KetQuaLuuThong(ok=r.fixed[:1] in ("Y", "1"), message=truong(r, "AF"))
