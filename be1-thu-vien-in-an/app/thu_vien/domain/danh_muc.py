"""UC-04 tra cứu, UC-30 nhập đầu sách / bản sách / mã vạch. Thêm, sửa dùng SQLModel; tìm kiếm dùng SQL (tsvector)."""

from __future__ import annotations

import unicodedata
import uuid
from typing import Any

from sqlmodel import Session, select

from app.chung.phu_thuoc import ctx
from app.core.bao_mat import AuthUser, co_quyen_co_so
from app.core.db import db, engine
from app.core.loi import AppError, khong_co_quyen, khong_tim_thay
from app.thu_vien.data.models import Copy, Title

COT_DAU_SACH = ("isbn", "name", "authors", "publisher", "pub_year", "subject", "material_type")

_CO_DAU = "áàảãạăắằẳẵặâấầẩẫậđéèẻẽẹêếềểễệíìỉĩịóòỏõọôốồổỗộơớờởỡợúùủũụưứừửữựýỳỷỹỵ"
_KHONG_DAU = "aaaaaaaaaaaaaaaaadeeeeeeeeeeeiiiiiooooooooooooooooouuuuuuuuuuuyyyyy"


def _bo_dau(s: str) -> str:
    s = s.replace("đ", "d").replace("Đ", "D")
    return "".join(ch for ch in unicodedata.normalize("NFD", s) if unicodedata.category(ch) != "Mn").lower()


def _sql_bo_dau(col: str) -> str:
    return f"translate(lower(COALESCE({col}, '')), '{_CO_DAU}', '{_KHONG_DAU}')"


def tim(q: str, campus_id: str | None, page: int, size: int) -> dict[str, Any]:
    """Tìm theo tên, tác giả, ISBN, chủ đề (hỗ trợ cả tiếng Việt có dấu và không dấu)."""
    where = "TRUE"
    q_kd = _bo_dau(q)
    if q:
        where = (
            f"(t.search_vector @@ plainto_tsquery('simple', :q) OR t.name ILIKE '%' || :q || '%' "
            f"OR t.authors ILIKE '%' || :q || '%' OR t.subject ILIKE '%' || :q || '%' OR t.isbn = :q "
            f"OR {_sql_bo_dau('t.name')} LIKE '%' || :q_kd || '%' "
            f"OR {_sql_bo_dau('t.authors')} LIKE '%' || :q_kd || '%' "
            f"OR {_sql_bo_dau('t.subject')} LIKE '%' || :q_kd || '%')"
        )
    rows = db.many(
        f"""SELECT t.id, t.isbn, t.name, t.authors, t.publisher, t.pub_year, t.subject, t.material_type,
              count(c.id) FILTER (WHERE c.status <> 'LOST' AND (CAST(:cp AS uuid) IS NULL OR c.campus_id = CAST(:cp AS uuid))) AS total_copies,
              count(c.id) FILTER (WHERE c.status = 'AVAILABLE' AND (CAST(:cp AS uuid) IS NULL OR c.campus_id = CAST(:cp AS uuid))) AS available_copies,
              count(*) OVER() AS total_count
            FROM title t LEFT JOIN copy c ON c.title_id = t.id
            WHERE {where}
            GROUP BY t.id ORDER BY t.name LIMIT :lim OFFSET :off""",
        {"q": q, "q_kd": q_kd, "cp": campus_id, "lim": size, "off": (page - 1) * size},
    )
    total = rows[0]["total_count"] if rows else 0
    return {
        "items": [{k: v for k, v in r.items() if k != "total_count"} for r in rows],
        "total": total,
        "page": page,
        "size": size,
    }


def chi_tiet(title_id: str) -> dict[str, Any]:
    p = {"t": title_id}
    t = db.one(
        "SELECT id, isbn, name, authors, publisher, pub_year, subject, material_type FROM title WHERE id = :t", p
    )
    if not t:
        raise khong_tim_thay("đầu sách")
    ton_kho = db.many(
        """SELECT cp.id AS campus_id, cp.code, cp.name,
             count(c.id) FILTER (WHERE c.status <> 'LOST') AS total,
             count(c.id) FILTER (WHERE c.status = 'AVAILABLE') AS available,
             min(l.due_date) FILTER (WHERE l.returned_at IS NULL) AS earliest_due
           FROM copy c JOIN campus cp ON cp.id = c.campus_id LEFT JOIN loan l ON l.copy_id = c.id AND l.returned_at IS NULL
           WHERE c.title_id = :t GROUP BY cp.id ORDER BY cp.code""",
        p,
    )
    ke = db.many(
        "SELECT c.campus_id, c.shelf_code, c.status FROM copy c WHERE c.title_id = :t AND c.status <> 'LOST' "
        "ORDER BY c.campus_id, c.shelf_code",
        p,
    )
    cho = db.one("SELECT count(*) AS n FROM reservation WHERE title_id = :t AND status = 'WAITING'", p)
    return {**t, "availability": ton_kho, "shelves": ke, "waiting_reservations": cho["n"] if cho else 0}


def ds_ban_sach(staff: AuthUser, title_id: str | None, barcode: str | None) -> list[dict[str, Any]]:
    """Bản sách của một đầu sách (hoặc tìm theo mã vạch) để thủ thư chuyển kệ, báo mất/hỏng."""
    if not title_id and not barcode:
        raise AppError(400, "BAD_REQUEST", "Cần title_id hoặc barcode")
    loc_co_so = ""
    params: dict[str, Any] = {"t": title_id, "b": barcode}
    if staff.role == "LIBRARIAN":
        loc_co_so = "AND c.campus_id = ANY(CAST(:cs AS uuid[]))"
        params["cs"] = list(staff.campus_ids)
    return db.many(
        f"""SELECT c.id, c.barcode, c.title_id, t.name AS title_name, c.campus_id, cp.code AS campus_code,
                   c.shelf_code, c.status
            FROM copy c JOIN title t ON t.id = c.title_id JOIN campus cp ON cp.id = c.campus_id
            WHERE (CAST(:t AS uuid) IS NULL OR c.title_id = CAST(:t AS uuid))
              AND (CAST(:b AS text) IS NULL OR c.barcode = :b)
              {loc_co_so}
            ORDER BY cp.code, c.barcode LIMIT 200""",
        params,
    )


def tao_dau_sach(staff: AuthUser, d: dict[str, Any], ip: str | None) -> dict[str, Any]:
    with Session(engine) as s:
        t = Title(**{k: d[k] for k in COT_DAU_SACH if d.get(k) is not None})
        s.add(t)
        s.commit()
        s.refresh(t)
        out = t.model_dump()
    ctx.be2.ghi_audit(
        actorId=staff.id, action="TITLE_CREATE", targetType="TITLE", targetId=str(out["id"]), after=out, ip=ip
    )
    return out


def sua_dau_sach(staff: AuthUser, id: str, d: dict[str, Any], ip: str | None) -> dict[str, Any]:
    with Session(engine) as s:
        t = s.get(Title, uuid.UUID(id))
        if not t:
            raise khong_tim_thay("đầu sách")
        before = t.model_dump()
        keys = [k for k in COT_DAU_SACH if k in d]
        if not keys:
            return before
        for k in keys:
            setattr(t, k, d[k])
        s.add(t)
        s.commit()
        s.refresh(t)
        after = t.model_dump()
    ctx.be2.ghi_audit(
        actorId=staff.id, action="TITLE_UPDATE", targetType="TITLE", targetId=id, before=before, after=after, ip=ip
    )
    return after


def tao_ban_sach(
    staff: AuthUser, title_id: str, barcode: str, campus_id: str, shelf_code: str | None, ip: str | None
) -> dict[str, Any]:
    if not co_quyen_co_so(staff, campus_id):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    with Session(engine) as s:
        if s.exec(select(Copy.id).where(Copy.barcode == barcode)).first():
            raise AppError(409, "BARCODE_EXISTS", "Mã vạch đã tồn tại, mỗi bản sách phải có mã vạch riêng")
        cp = Copy(title_id=uuid.UUID(title_id), barcode=barcode, campus_id=uuid.UUID(campus_id), shelf_code=shelf_code)
        s.add(cp)
        s.commit()
        s.refresh(cp)
        out = cp.model_dump()
    ctx.be2.ghi_audit(
        actorId=staff.id, action="COPY_CREATE", targetType="COPY", targetId=str(out["id"]), after=out, ip=ip
    )
    return out


def chuyen_ke(staff: AuthUser, copy_id: str, shelf_code: str, ip: str | None = None) -> dict[str, Any]:
    with Session(engine) as s:
        cp = s.get(Copy, uuid.UUID(copy_id))
        if not cp:
            raise khong_tim_thay("bản sách")
        if not co_quyen_co_so(staff, cp.campus_id):
            raise khong_co_quyen("Bạn không phụ trách cơ sở này")
        before = cp.model_dump()
        cp.shelf_code = shelf_code
        s.add(cp)
        s.commit()
        s.refresh(cp)
        after = cp.model_dump()
    ctx.be2.ghi_audit(
        actorId=staff.id,
        action="COPY_MOVE_SHELF",
        targetType="COPY",
        targetId=str(after["id"]),
        before=before,
        after=after,
        ip=ip,
    )
    return after


def nhap_hang_loat(staff: AuthUser, items: list[dict[str, Any]], dry_run: bool, ip: str | None) -> dict[str, Any]:
    """Nhập hàng loạt từ dữ liệu chuyển đổi (BRD 4.2: kiểm tra chất lượng dữ liệu trước khi chạy thật).
    dry_run = True chỉ trả báo cáo lỗi: mã vạch trùng trong file, trùng trong DB, mã cơ sở sai, thiếu tên."""
    campuses = {c["code"]: c["id"] for c in db.many("SELECT id, code FROM campus")}
    all_barcodes = [c["barcode"] for t in items for c in (t.get("copies") or [])]
    in_db = {r["barcode"] for r in db.many("SELECT barcode FROM copy WHERE barcode = ANY(:b)", {"b": all_barcodes})}
    seen: set[str] = set()
    errors: list[dict[str, Any]] = []
    for i, t in enumerate(items):
        if not (t.get("name") or "").strip():
            errors.append({"index": i, "error": "MISSING_NAME"})
        for c in t.get("copies") or []:
            bc = c.get("barcode")
            if not (bc or "").strip():
                errors.append({"index": i, "error": "MISSING_BARCODE"})
            elif bc in seen:
                errors.append({"index": i, "barcode": bc, "error": "DUPLICATE_IN_FILE"})
            elif bc in in_db:
                errors.append({"index": i, "barcode": bc, "error": "BARCODE_EXISTS"})
            seen.add(bc)
            if c.get("campus_code") not in campuses:
                errors.append({"index": i, "barcode": bc, "error": "UNKNOWN_CAMPUS"})
            elif not co_quyen_co_so(staff, campuses[c["campus_code"]]):
                errors.append({"index": i, "barcode": bc, "error": "CAMPUS_NOT_IN_SCOPE"})
    report = {"titles": len(items), "copies": len(all_barcodes), "errors": errors, "imported": False}
    if not dry_run and any(e.get("error") == "CAMPUS_NOT_IN_SCOPE" for e in errors):
        raise khong_co_quyen("Bạn không phụ trách cơ sở này")
    if dry_run or errors:
        return report
    with Session(engine) as s:
        for t in items:
            title = Title(**{k: t[k] for k in COT_DAU_SACH if t.get(k) is not None})
            s.add(title)
            s.flush()
            for cp in t.get("copies") or []:
                s.add(
                    Copy(
                        title_id=title.id,
                        barcode=cp["barcode"],
                        campus_id=campuses[cp["campus_code"]],
                        shelf_code=cp.get("shelf_code"),
                    )
                )
        s.commit()
    ctx.be2.ghi_audit(
        actorId=staff.id,
        action="CATALOG_IMPORT",
        targetType="CATALOG",
        targetId=f"{len(items)} titles",
        after={"titles": len(items), "copies": len(all_barcodes)},
        ip=ip,
    )
    return {**report, "imported": True}
