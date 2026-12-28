"""Dữ liệu mẫu cho dev: 5 cơ sở, chính sách mượn theo BRD 4.3, vài bạn đọc, thủ thư, quản trị, kế toán, sách và bản sách.
Máy in mẫu nằm ở BE 2 giả lập (QR SLP1.CS1-T1-01). Chạy lại được (bỏ qua bản ghi đã có).

Dùng: `python -m app.seed`
"""

from __future__ import annotations

import logging

from app.core.db import db

log = logging.getLogger("seed")

CS1_ID = "11111111-1111-4111-8111-111111111101"
CO_SO = [
    ("CS1", "Cơ sở 1 · Trung tâm", True),
    ("CS2", "Cơ sở 2", False),
    ("CS3", "Cơ sở 3", False),
    ("CS4", "Cơ sở 4", False),
    ("CS5", "Cơ sở 5", False),
]

# Chính sách mặc định BRD 4.3 (nhà trường chốt lại): nhóm, loại, số cuốn, ngày mượn, lần gia hạn, ngày gia hạn, phạt/ngày
CHINH_SACH = [
    ("STUDENT", "BOOK", 6, 30, 1, 15, 1000),
    ("LECTURER", "BOOK", 15, 90, 2, 30, 1000),
    ("STAFF", "BOOK", 15, 90, 2, 30, 1000),
    *[(g, t, 0, 0, 0, 0, 0) for t in ("THESIS", "RARE") for g in ("STUDENT", "LECTURER", "STAFF")],
]

NGUOI_DUNG = [
    ("anh.nm22@truong.edu.vn", "Nguyễn Minh Anh", "22510423", "STUDENT"),
    ("binh.tv23@truong.edu.vn", "Trần Văn Bình", "23510001", "STUDENT"),
    ("lan.gv@truong.edu.vn", "Phạm Thị Lan", "GV0012", "LECTURER"),
    ("thuthu.cs1@truong.edu.vn", "Lê Thu Thủy", "CB0101", "STAFF"),
    ("quantri@truong.edu.vn", "Hoàng Quản Trị", "CB0001", "STAFF"),
    ("ketoan@truong.edu.vn", "Đỗ Kế Toán", "CB0201", "STAFF"),
]

DAU_SACH = [
    (
        "978-604-0-12345-6",
        "Học máy cơ bản",
        "Vũ Hữu Tiệp",
        "NXB Khoa học và Kỹ thuật",
        2025,
        "Tin học",
        "BOOK",
        ["0100500000", "0100500001"],
    ),
    (
        "978-604-1-11111-1",
        "Cấu trúc dữ liệu và giải thuật",
        "Lê Minh Hoàng",
        "NXB ĐHQG",
        2023,
        "Tin học",
        "BOOK",
        ["0100500100"],
    ),
    (
        "978-604-2-22222-2",
        "Kinh tế vĩ mô",
        "N. Gregory Mankiw",
        "NXB Thống kê",
        2022,
        "Kinh tế",
        "BOOK",
        ["0100500200", "0100500201", "0100500202"],
    ),
    (
        None,
        "Luận văn: Hệ thống thư viện thông minh",
        "Nguyễn Văn A",
        "Trường",
        2024,
        "Luận văn",
        "THESIS",
        ["0100500300"],
    ),
]


def seed() -> None:
    with db.tx() as c:
        for code, name, pilot in CO_SO:
            db.exec(
                """INSERT INTO campus (id, code, name, is_pilot)
                   VALUES (COALESCE(CAST(:id AS uuid), gen_random_uuid()), :c, :n, :p)
                   ON CONFLICT (code) DO NOTHING""",
                {"id": CS1_ID if code == "CS1" else None, "c": code, "n": name, "p": pilot},
                c,
            )
        cs1 = db.one("SELECT id FROM campus WHERE code = 'CS1'", None, c)["id"]  # type: ignore[index]
        if str(cs1) != CS1_ID:
            log.warning("Giữ nguyên ID CS1 cũ %s. Kiểm tra campus_id của máy in BE 2 trước khi nhả lệnh.", cs1)

        for g, t, items, days, ren, ren_days, fine in CHINH_SACH:
            if not db.one(
                "SELECT 1 FROM loan_policy WHERE user_group = :g AND material_type = :t", {"g": g, "t": t}, c
            ):
                db.exec(
                    """INSERT INTO loan_policy (user_group, material_type, max_items, loan_days, max_renewals, renew_days,
                             fine_per_day, effective_from) VALUES (:g, :t, :i, :d, :r, :rd, :f, '2026-01-01')""",
                    {"g": g, "t": t, "i": items, "d": days, "r": ren, "rd": ren_days, "f": fine},
                    c,
                )

        for email, name, code, grp in NGUOI_DUNG:
            db.exec(
                """INSERT INTO app_user (email, full_name, student_code, user_group, home_campus_id, last_synced_at)
                       VALUES (:e, :n, :c, :g, :cs, now()) ON CONFLICT (email) DO NOTHING""",
                {"e": email, "n": name, "c": code, "g": grp, "cs": cs1},
                c,
            )

        def uid(email: str) -> object:
            return db.one("SELECT id FROM app_user WHERE email = :e", {"e": email}, c)["id"]  # type: ignore[index]

        thu_thu, quan_tri, ke_toan = (
            uid("thuthu.cs1@truong.edu.vn"),
            uid("quantri@truong.edu.vn"),
            uid("ketoan@truong.edu.vn"),
        )
        db.exec(
            "INSERT INTO staff_account (user_id, role) VALUES (:u, 'LIBRARIAN') ON CONFLICT DO NOTHING",
            {"u": thu_thu},
            c,
        )
        db.exec(
            "INSERT INTO staff_account (user_id, role) VALUES (:u, 'ACCOUNTANT') ON CONFLICT DO NOTHING",
            {"u": ke_toan},
            c,
        )
        db.exec(
            "INSERT INTO staff_campus_scope (user_id, campus_id) VALUES (:u, :c) ON CONFLICT DO NOTHING",
            {"u": thu_thu, "c": cs1},
            c,
        )
        db.exec(
            "INSERT INTO staff_account (user_id, role, mfa_required) VALUES (:u, 'ADMIN', true) ON CONFLICT DO NOTHING",
            {"u": quan_tri},
            c,
        )
        db.exec(
            """INSERT INTO card_mapping (user_id, card_type, card_value) VALUES (:u, 'MAGNETIC', 'MG-0093381')
                   ON CONFLICT DO NOTHING""",
            {"u": uid("anh.nm22@truong.edu.vn")},
            c,
        )

        for isbn, name, authors, pub, year, subject, kind, barcodes in DAU_SACH:
            t = db.one("SELECT id FROM title WHERE name = :n", {"n": name}, c)
            if not t:
                t = db.one(
                    """INSERT INTO title (isbn, name, authors, publisher, pub_year, subject, material_type)
                              VALUES (:i, :n, :a, :p, :y, :s, :t) RETURNING id""",
                    {"i": isbn, "n": name, "a": authors, "p": pub, "y": year, "s": subject, "t": kind},
                    c,
                )
            for i, b in enumerate(barcodes):
                db.exec(
                    """INSERT INTO copy (title_id, barcode, campus_id, shelf_code) VALUES (:t, :b, :c, :s)
                           ON CONFLICT (barcode) DO NOTHING""",
                    {"t": t["id"], "b": b, "c": cs1, "s": f"B3-{10 + i}"},
                    c,
                )  # type: ignore[index]


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    seed()
    log.info("Seed xong. Máy in mẫu (BE 2 giả lập): quét QR SLP1.CS1-T1-01")
