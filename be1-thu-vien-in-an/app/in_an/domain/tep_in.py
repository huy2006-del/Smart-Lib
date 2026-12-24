"""UC-11: một cổng tải file duy nhất cho cả 3 FE (SQ-03).

Client PUT thẳng lên kho S3 bằng URL tạm, BE 1 không nhận nội dung file qua API.
Chỉ chủ sở hữu xem được; thủ thư không xem nội dung.
"""

from __future__ import annotations

import logging
import uuid
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from app.chung.phu_thuoc import ctx
from app.core.bao_mat import AuthUser
from app.core.config import settings
from app.core.db import db
from app.core.loi import AppError, khong_tim_thay
from app.core.thoi_gian import bay_gio
from app.in_an.domain.xu_ly_tep import (
    LOAI_CHO_PHEP,
    LoiXuLyTep,
    dem_trang_pdf,
    gop_anh_sang_pdf,
    nhan_dien_loai,
    quet_virus,
    tai_google_drive,
    xu_ly_tep,
)

log = logging.getLogger("tep_in")
FILE_TTL_GIO = 24  # file chưa gửi lệnh thì tự xóa sau thời gian này
_nen = ThreadPoolExecutor(max_workers=4, thread_name_prefix="xu-ly-tep")


def khoi_tao(u: AuthUser, original_name: str, content_type: str, size_bytes: int, source: str | None) -> dict[str, Any]:
    if content_type not in LOAI_CHO_PHEP:
        raise AppError(422, "FILE_TYPE_NOT_SUPPORTED", "Chỉ hỗ trợ PDF, Word (doc, docx), ảnh JPG/PNG")
    if size_bytes > settings.MAX_UPLOAD_MB * 1024 * 1024:
        raise AppError(422, "FILE_TOO_LARGE", f"File tối đa {settings.MAX_UPLOAD_MB} MB")
    key = f"enc/{bay_gio().strftime('%Y/%m/%d')}/{uuid.uuid4()}"
    f = db.one(
        """INSERT INTO print_file (owner_id, storage_key, original_name, content_type, size_bytes, source, delete_after)
           VALUES (:u, :k, :n, :ct, :sz, COALESCE(:src, 'UPLOAD'), now() + make_interval(hours => :h))
           RETURNING id, status, delete_after""",
        {
            "u": u.id,
            "k": key,
            "n": original_name[:300],
            "ct": content_type,
            "sz": size_bytes,
            "src": source,
            "h": FILE_TTL_GIO,
        },
    )
    assert f
    upload_headers = {"Content-Type": content_type}
    if settings.STORAGE_MODE == "s3":
        upload_headers["x-amz-server-side-encryption"] = "AES256"
    return {
        "file_id": f["id"],
        "upload_url": ctx.kho.url_tai_len(key, content_type, 900),
        "upload_method": "PUT",
        "upload_headers": upload_headers,
        "delete_after": f["delete_after"],
    }


def cua_chu(u: AuthUser, id: str, *, cho_phep_tu_choi: bool = False) -> dict[str, Any]:
    f = db.one("SELECT * FROM print_file WHERE id = :id", {"id": id})
    # Truy cập file người khác bằng cách sửa đường dẫn → 404 (BRD 10.3)
    if not f or str(f["owner_id"]) != u.id:
        raise khong_tim_thay("file")
    if f["deleted_at"] and not (cho_phep_tu_choi and f["status"] == "REJECTED"):
        raise khong_tim_thay("file")
    return f


def chi_tiet(u: AuthUser, id: str) -> dict[str, Any]:
    f = cua_chu(u, id, cho_phep_tu_choi=True)
    keys = (
        "id",
        "original_name",
        "content_type",
        "size_bytes",
        "source",
        "status",
        "page_count",
        "scan_status",
        "reject_reason",
        "delete_after",
    )
    return {k: f[k] for k in keys}


def gop_anh(u: AuthUser, file_ids: list[str], original_name: str) -> dict[str, Any]:
    """Gộp nhiều file ảnh (JPEG/PNG) đã tải lên thành một file PDF nhiều trang (tự xoay theo EXIF)."""
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    bat_buoc_quet = settings.ENVIRONMENT in {"production", "prod"}
    buffers: list[bytes] = []
    tong_size = 0
    scan = "SKIPPED"
    for fid in file_ids:
        f = cua_chu(u, fid)
        if f["content_type"] not in ("image/jpeg", "image/png"):
            raise AppError(422, "FILE_TYPE_NOT_SUPPORTED", "Chỉ hỗ trợ gộp các file ảnh JPG/PNG")
        buf = ctx.kho.doc(f["storage_key"])
        if buf is None:
            raise AppError(409, "FILE_NOT_UPLOADED", "Một hoặc nhiều ảnh chưa được tải lên kho")
        thuc_te = nhan_dien_loai(buf)
        if thuc_te not in ("jpg", "png") or LOAI_CHO_PHEP.get(f["content_type"]) != thuc_te:
            raise AppError(422, "FILE_TYPE_MISMATCH", "Nội dung ảnh không khớp định dạng khai báo")
        tong_size += len(buf)
        if tong_size > max_bytes:
            raise AppError(422, "FILE_TOO_LARGE", f"Tổng kích thước ảnh tối đa {settings.MAX_UPLOAD_MB} MB")
        if settings.CLAMAV_HOST:
            try:
                res = quet_virus(buf, settings.CLAMAV_HOST, settings.CLAMAV_PORT)
            except Exception as e:
                raise AppError(503, "SCAN_UNAVAILABLE", "Hệ thống quét virus đang không sẵn sàng") from e
            if res == "INFECTED":
                raise AppError(422, "INFECTED", "Phát hiện mã độc trong ảnh tải lên")
            scan = "CLEAN"
        elif bat_buoc_quet:
            raise AppError(503, "SCAN_UNAVAILABLE", "Hệ thống quét virus chưa được cấu hình")
        buffers.append(buf)

    pdf = gop_anh_sang_pdf(buffers)
    pages = dem_trang_pdf(pdf)
    key = f"enc/{bay_gio().strftime('%Y/%m/%d')}/{uuid.uuid4()}.pdf"
    ctx.kho.ghi(key, pdf, "application/pdf")
    ten = original_name[:300] if original_name.lower().endswith(".pdf") else f"{original_name[:296]}.pdf"
    row = db.one(
        """INSERT INTO print_file (owner_id, storage_key, pdf_storage_key, original_name, content_type, size_bytes,
             source, status, page_count, scan_status, delete_after)
           VALUES (:u, :k, :k, :n, 'application/pdf', :sz, 'CAMERA', 'READY', :p, :s, now() + make_interval(hours => :h))
           RETURNING id""",
        {"u": u.id, "k": key, "n": ten, "sz": len(pdf), "p": pages, "s": scan, "h": FILE_TTL_GIO},
    )
    assert row
    return chi_tiet(u, str(row["id"]))


def nhap_google_drive(
    u: AuthUser, drive_file_id: str, access_token: str, original_name: str | None = None
) -> dict[str, Any]:
    """Nhập file từ Google Drive (Docs/Slides/Sheets xuất PDF hoặc file hỗ trợ), chạy đủ đường ống xử lý."""
    max_bytes = settings.MAX_UPLOAD_MB * 1024 * 1024
    buf, ten_goc, content_type = tai_google_drive(drive_file_id, access_token, max_bytes)
    ten = (original_name or ten_goc)[:300]
    key = f"enc/{bay_gio().strftime('%Y/%m/%d')}/{uuid.uuid4()}"
    ctx.kho.ghi(key, buf, content_type)
    f = db.one(
        """INSERT INTO print_file (owner_id, storage_key, original_name, content_type, size_bytes, source, status, delete_after)
           VALUES (:u, :k, :n, :ct, :sz, 'GOOGLE_DRIVE', 'PROCESSING', now() + make_interval(hours => :h))
           RETURNING id""",
        {"u": u.id, "k": key, "n": ten, "ct": content_type, "sz": len(buf), "h": FILE_TTL_GIO},
    )
    assert f
    _xu_ly_an_toan(str(f["id"]))
    return chi_tiet(u, str(f["id"]))


def hoan_tat(u: AuthUser, id: str) -> dict[str, Any]:
    """Client báo đã tải xong → đưa vào xử lý nền; job định kỳ quét lại file kẹt nếu máy chủ khởi động lại."""
    f = cua_chu(u, id)
    if f["status"] != "UPLOADING":
        return chi_tiet(u, id)
    db.exec("UPDATE print_file SET status = 'PROCESSING' WHERE id = :id AND status = 'UPLOADING'", {"id": id})
    _nen.submit(_xu_ly_an_toan, id)
    return chi_tiet(u, id)


def xem_truoc(u: AuthUser, id: str) -> dict[str, Any]:
    """Bản PDF xem trước cho chủ file."""
    f = cua_chu(u, id)
    if f["status"] != "READY":
        raise AppError(409, "FILE_NOT_READY", "File chưa xử lý xong")
    return {"url": ctx.kho.url_tai_ve(f["pdf_storage_key"], 300), "expires_in": 300}


def _xu_ly_an_toan(id: str) -> None:
    """Khóa theo từng file để worker và job quét file kẹt không xử lý trùng; lỗi lạ thì chuyển REJECTED."""

    def chay() -> None:
        try:
            xu_ly(id)
        except Exception:
            log.exception("Xử lý file %s lỗi", id)
            f = db.one("SELECT * FROM print_file WHERE id = :id AND status = 'PROCESSING'", {"id": id})
            if f:
                _tu_choi(f, "PROCESSING_FAILED")

    db.with_job_lock(f"xu-ly-tep:{id}", chay)


def xu_ly(id: str) -> None:
    f = db.one("SELECT * FROM print_file WHERE id = :id AND status = 'PROCESSING'", {"id": id})
    if not f:
        return
    buf = ctx.kho.doc(f["storage_key"])
    if buf is None:
        return _tu_choi(f, "FILE_NOT_UPLOADED")
    if len(buf) > settings.MAX_UPLOAD_MB * 1024 * 1024:
        return _tu_choi(f, "FILE_TOO_LARGE")
    try:
        pdf, pages, scan = xu_ly_tep(
            buf,
            f["content_type"],
            clamav_host=settings.CLAMAV_HOST,
            clamav_port=settings.CLAMAV_PORT,
            soffice_bin=settings.SOFFICE_BIN,
            bat_buoc_quet=settings.ENVIRONMENT in {"production", "prod"},
        )
    except LoiXuLyTep as e:
        return _tu_choi(f, e.reason)
    pdf_key = f["storage_key"] if f["content_type"] == "application/pdf" else f"{f['storage_key']}.pdf"
    if pdf_key != f["storage_key"]:
        ctx.kho.ghi(pdf_key, pdf, "application/pdf")
    db.exec(
        """UPDATE print_file SET status = 'READY', pdf_storage_key = :k, page_count = :p, scan_status = :s
           WHERE id = :id AND status = 'PROCESSING'""",
        {"id": id, "k": pdf_key, "p": pages, "s": scan},
    )


def _tu_choi(f: dict[str, Any], reason: str) -> None:
    db.exec(
        """UPDATE print_file SET status = 'REJECTED', reject_reason = CAST(:r AS varchar),
             scan_status = CASE WHEN CAST(:r AS varchar) = 'INFECTED' THEN 'INFECTED' ELSE scan_status END, delete_after = now()
           WHERE id = :id""",
        {"id": f["id"], "r": reason},
    )
    # File có virus hoặc không hỗ trợ: xóa ngay
    xoa_vat_ly(f)


def xoa_vat_ly(f: dict[str, Any]) -> bool:
    """Xóa file vật lý khỏi kho; chỉ đánh dấu deleted_at khi xóa thành công toàn bộ, nếu lỗi sẽ để job thử lại."""
    all_ok = True
    for k in {f["storage_key"], f.get("pdf_storage_key")} - {None}:
        try:
            ctx.kho.xoa(k)
        except Exception:
            all_ok = False
            log.warning("Không xóa được %s, sẽ thử lại ở lượt sau", k)
    if not all_ok:
        return False
    db.exec(
        "UPDATE print_file SET deleted_at = now(), status = CASE WHEN status = 'REJECTED' THEN status ELSE 'DELETED' END "
        "WHERE id = :id",
        {"id": f["id"]},
    )
    return True


def don_dep() -> int:
    """Job: xóa file đã quá hạn lưu (in xong, hết hạn lệnh, bỏ dở). Không xóa file của lệnh đang chờ / đang in."""
    ds = db.many(
        """SELECT f.id, f.storage_key, f.pdf_storage_key FROM print_file f
           WHERE f.deleted_at IS NULL AND f.delete_after < now()
             AND NOT EXISTS (SELECT 1 FROM print_job j WHERE j.file_id = f.id
                             AND j.status IN ('AWAITING_PAYMENT','PENDING_HOLD','HELD','HOLD_FAILED','RELEASED','PRINTING'))
           LIMIT 500"""
    )
    for f in ds:
        xoa_vat_ly(f)
    return len(ds)


def xu_ly_ton() -> None:
    """Job: xử lý lại file kẹt ở PROCESSING."""
    for f in db.many(
        "SELECT id FROM print_file WHERE status = 'PROCESSING' AND created_at < now() - interval '2 minutes' LIMIT 20"
    ):
        _xu_ly_an_toan(str(f["id"]))
