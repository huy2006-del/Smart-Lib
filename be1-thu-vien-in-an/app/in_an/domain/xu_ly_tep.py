"""Đường ống xử lý file in (SQ-03): kiểm tra loại theo byte đầu → kiểm sâu DOCX → quét virus (clamd) → chuyển PDF → đếm trang.
File in ra đúng là file PDF đã chuyển mà bạn đọc xem trước."""

from __future__ import annotations

import io
import logging
import socket
import struct
import subprocess
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx

from app.core.loi import AppError

log = logging.getLogger("xu_ly_tep")

LOAI_CHO_PHEP = {
    "application/pdf": "pdf",
    "image/png": "png",
    "image/jpeg": "jpg",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
    "application/msword": "doc",
}

GOOGLE_EXPORT_MIME = {
    "application/vnd.google-apps.document",
    "application/vnd.google-apps.presentation",
    "application/vnd.google-apps.spreadsheet",
}

GOOGLE_EXPORT_MAX_BYTES = 10 * 1024 * 1024  # Giới hạn xuất PDF của Google Drive API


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


def kiem_tra_docx(buf: bytes, max_uncompressed_bytes: int = 100 * 1024 * 1024, max_entries: int = 1000) -> None:
    """Kiểm sâu cấu trúc DOCX: phải là ZIP hợp lệ chứa [Content_Types].xml & word/document.xml, chống zip bomb & XXE."""
    try:
        with zipfile.ZipFile(io.BytesIO(buf)) as zf:
            infos = zf.infolist()
            if len(infos) > max_entries:
                raise LoiXuLyTep("FILE_CORRUPTED")
            if sum(i.file_size for i in infos) > max_uncompressed_bytes:
                raise LoiXuLyTep("FILE_CORRUPTED")
            names = set(zf.namelist())
            if "[Content_Types].xml" not in names or "word/document.xml" not in names:
                raise LoiXuLyTep("FILE_CORRUPTED")
            doc_xml = zf.read("word/document.xml")
            if b"<!DOCTYPE" in doc_xml or b"<!ENTITY" in doc_xml:
                raise LoiXuLyTep("FILE_CORRUPTED")
            ET.fromstring(doc_xml)
    except LoiXuLyTep:
        raise
    except Exception as e:
        raise LoiXuLyTep("FILE_CORRUPTED") from e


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


def _anh_thanh_trang_a4(buf: bytes) -> Any:
    """Xoay ảnh theo EXIF, co giãn vừa trang A4 (150 dpi), căn giữa trên nền trắng."""
    from PIL import Image, ImageOps

    img = Image.open(io.BytesIO(buf))
    img = ImageOps.exif_transpose(img).convert("RGB")
    a4 = (1754, 1240) if img.width > img.height else (1240, 1754)
    margin = 38
    scale = min((a4[0] - 2 * margin) / img.width, (a4[1] - 2 * margin) / img.height)
    img = img.resize((max(1, int(img.width * scale)), max(1, int(img.height * scale))))
    page = Image.new("RGB", a4, "white")
    page.paste(img, ((a4[0] - img.width) // 2, (a4[1] - img.height) // 2))
    return page


def anh_sang_pdf(buf: bytes) -> bytes:
    """Ảnh → PDF một trang A4 (150 dpi), xoay đúng hướng theo EXIF, giữ tỉ lệ, căn giữa."""
    page = _anh_thanh_trang_a4(buf)
    out = io.BytesIO()
    page.save(out, "PDF", resolution=150)
    return out.getvalue()


def gop_anh_sang_pdf(buffers: list[bytes]) -> bytes:
    """Gộp nhiều ảnh (tự xoay theo EXIF) thành một file PDF nhiều trang."""
    if not buffers:
        raise LoiXuLyTep("PDF_EMPTY")
    pages = [_anh_thanh_trang_a4(b) for b in buffers]
    out = io.BytesIO()
    pages[0].save(out, "PDF", resolution=150, save_all=True, append_images=pages[1:])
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
    buf: bytes,
    khai_bao: str,
    *,
    clamav_host: str = "",
    clamav_port: int = 3310,
    soffice_bin: str = "",
    bat_buoc_quet: bool = False,
) -> tuple[bytes, int, str]:
    """Trả (pdf, số trang, kết quả quét CLEAN | SKIPPED)."""
    thuc_te = nhan_dien_loai(buf)
    ky_vong = LOAI_CHO_PHEP.get(khai_bao)
    if not thuc_te or not ky_vong or thuc_te != ky_vong:
        raise LoiXuLyTep("FILE_TYPE_MISMATCH")

    if thuc_te == "docx":
        kiem_tra_docx(buf)

    scan = "SKIPPED"
    if clamav_host:
        try:
            res = quet_virus(buf, clamav_host, clamav_port)
        except Exception as e:
            log.error("Không kết nối được ClamAV (%s:%s): %s", clamav_host, clamav_port, e)
            raise LoiXuLyTep("SCAN_UNAVAILABLE") from e
        if res == "INFECTED":
            raise LoiXuLyTep("INFECTED")
        scan = "CLEAN"
    elif bat_buoc_quet:
        raise LoiXuLyTep("SCAN_UNAVAILABLE")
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


def tai_google_drive(drive_file_id: str, access_token: str, max_bytes: int) -> tuple[bytes, str, str]:
    """Tải hoặc xuất PDF từ Google Drive (Docs, Slides, Sheets hoặc file hỗ trợ).
    Trả (bytes, original_name, content_type)."""
    headers = {"Authorization": f"Bearer {access_token}"}
    fid = quote(drive_file_id, safe="")
    try:
        meta_resp = httpx.get(
            f"https://www.googleapis.com/drive/v3/files/{fid}",
            params={"fields": "id,name,mimeType,size"},
            headers=headers,
            timeout=15,
        )
    except httpx.HTTPError as e:
        raise AppError(503, "DRIVE_UNAVAILABLE", "Không kết nối được Google Drive") from e
    if meta_resp.status_code == 401:
        raise AppError(401, "DRIVE_UNAUTHORIZED", "Phiên Google Drive không hợp lệ hoặc đã hết hạn")
    if meta_resp.status_code == 404:
        raise AppError(404, "DRIVE_FILE_NOT_FOUND", "Không tìm thấy file trên Google Drive")
    if meta_resp.status_code >= 400:
        raise AppError(502, "DRIVE_ERROR", f"Google Drive trả lỗi {meta_resp.status_code}")

    meta = meta_resp.json()
    mime = meta.get("mimeType", "")
    name = meta.get("name") or f"{drive_file_id}.pdf"
    size_meta = int(meta["size"]) if meta.get("size") else 0

    if mime in GOOGLE_EXPORT_MIME:
        url = f"https://www.googleapis.com/drive/v3/files/{fid}/export"
        params = {"mimeType": "application/pdf"}
        content_type = "application/pdf"
        if not name.lower().endswith(".pdf"):
            name = f"{name}.pdf"
        limit = min(max_bytes, GOOGLE_EXPORT_MAX_BYTES)
    elif mime in LOAI_CHO_PHEP:
        if size_meta > max_bytes:
            raise AppError(422, "FILE_TOO_LARGE", "File vượt quá kích thước cho phép")
        url = f"https://www.googleapis.com/drive/v3/files/{fid}"
        params = {"alt": "media"}
        content_type = mime
        limit = max_bytes
    else:
        raise AppError(422, "FILE_TYPE_NOT_SUPPORTED", "Định dạng Google Drive này không hỗ trợ in")

    try:
        dl = httpx.get(url, params=params, headers=headers, timeout=30)
    except httpx.HTTPError as e:
        raise AppError(503, "DRIVE_UNAVAILABLE", "Không tải được nội dung từ Google Drive") from e
    if dl.status_code >= 400:
        raise AppError(502, "DRIVE_ERROR", f"Xuất/tải file từ Google Drive thất bại ({dl.status_code})")
    buf = dl.content
    if len(buf) > limit:
        raise AppError(422, "FILE_TOO_LARGE", "File vượt quá kích thước cho phép")
    return buf, name, content_type
