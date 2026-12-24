"""Đường ống xử lý file in (SQ-03): kiểm tra loại theo byte đầu → quét virus (clamd) → chuyển PDF → đếm trang.
File in ra đúng là file PDF đã chuyển mà bạn đọc xem trước."""

from __future__ import annotations

import io
import logging
import socket
import struct
import subprocess
import tempfile
from pathlib import Path

log = logging.getLogger("xu_ly_tep")

LOAI_CHO_PHEP = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/jpeg": "jpg",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/msword": "doc",
}


class LoiXuLyTep(Exception):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def nhan_dien_loai(buf: bytes) -> str | None:
    """Nhận diện loại file theo byte đầu (không tin phần mở rộng / khai báo của client)."""
    if buf[:5] == b"%PDF-":
        return "pdf"
    if buf[:8] == b"\x89PNG\r\n\x1a\n":
        return "png"
    if buf[:3] == b"\xff\xd8\xff":
        return "jpg"
    if buf[:4] == b"PK\x03\x04":
        return "docx"
    if buf[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return "doc"
    return None


def quet_virus(buf: bytes, host: str, port: int) -> str:
    """Quét qua clamd (lệnh INSTREAM). Trả 'CLEAN' | 'INFECTED'."""
    with socket.create_connection((host, port), timeout=30) as s:
        s.sendall(b"zINSTREAM\0")
        for i in range(0, len(buf), 64 * 1024):
            chunk = buf[i : i + 64 * 1024]
            s.sendall(struct.pack(">I", len(chunk)) + chunk)
        s.sendall(struct.pack(">I", 0))
        out = b""
        while True:
            d = s.recv(4096)
            if not d:
                break
            out += d
    return "INFECTED" if b"FOUND" in out else "CLEAN"


def anh_sang_pdf(buf: bytes) -> bytes:
    """Ảnh → PDF một trang A4 (150 dpi), giữ tỉ lệ, căn giữa. Ảnh nằm ngang thì xoay trang ngang."""
    from PIL import Image

    img = Image.open(io.BytesIO(buf)).convert("RGB")
    a4 = (1754, 1240) if img.width > img.height else (1240, 1754)
    margin = 38
    scale = min((a4[0] - 2 * margin) / img.width, (a4[1] - 2 * margin) / img.height)
    img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))))
    page = Image.new("RGB", a4, "white")
    page.paste(img, ((a4[0] - img.width) // 2, (a4[1] - img.height) // 2))
    out = io.BytesIO()
    page.save(out, "PDF", resolution=150)
    return out.getvalue()


def word_sang_pdf(buf: bytes, loai: str, soffice_bin: str) -> bytes:
    """Word → PDF bằng LibreOffice headless."""
    with tempfile.TemporaryDirectory(prefix="slconv-") as d:
        inp = Path(d) / f"in.{loai}"
        inp.write_bytes(buf)
        subprocess.run(
            [
                soffice_bin,
                f"-env:UserInstallation={(Path(d) / 'profile').as_uri()}",
                "--headless",
                "--convert-to",
                "pdf",
                "--outdir",
                d,
                str(inp),
            ],
            check=True,
            timeout=120,
            capture_output=True,
        )
        return (Path(d) / "in.pdf").read_bytes()


def dem_trang_pdf(buf: bytes) -> int:
    from pypdf import PdfReader

    return len(PdfReader(io.BytesIO(buf)).pages)


def xu_ly_tep(
    buf: bytes, khai_bao: str, *, clamav_host: str = "", clamav_port: int = 3310, soffice_bin: str = ""
) -> tuple[bytes, int, str]:
    """Trả (pdf, số trang, kết quả quét CLEAN | SKIPPED)."""
    thuc_te = nhan_dien_loai(buf)
    ky_vong = LOAI_CHO_PHEP.get(khai_bao)
    if not thuc_te or not ky_vong or thuc_te != ky_vong:
        raise LoiXuLyTep("FILE_TYPE_MISMATCH")

    scan = "SKIPPED"
    if clamav_host:
        if quet_virus(buf, clamav_host, clamav_port) == "INFECTED":
            raise LoiXuLyTep("INFECTED")
        scan = "CLEAN"
    else:
        log.warning("Chưa cấu hình CLAMAV_HOST, bỏ qua quét virus (chỉ chấp nhận khi dev)")

    if thuc_te == "pdf":
        pdf = buf
    elif thuc_te in ("png", "jpg"):
        pdf = anh_sang_pdf(buf)
    else:
        if not soffice_bin:
            raise LoiXuLyTep("CONVERTER_NOT_CONFIGURED")
        pdf = word_sang_pdf(buf, thuc_te, soffice_bin)
    try:
        pages = dem_trang_pdf(pdf)
    except Exception:
        raise LoiXuLyTep("PDF_UNREADABLE")
    if pages < 1:
        raise LoiXuLyTep("PDF_EMPTY")
    return pdf, pages, scan
