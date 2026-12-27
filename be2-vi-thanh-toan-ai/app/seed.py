"""Dữ liệu mẫu BE 2 (idempotent — chạy lặp lại an toàn): bảng giá mặc định khớp BE 1, 2 máy in SLP1.CS1-* và 1 tài liệu AI.

Dùng: `python -m app.seed`
"""

from __future__ import annotations

import logging

from app.bang_gia_so_cai.domain.tinh_gia import tinh_don_gia_mac_dinh
from app.core.db import db

log = logging.getLogger("be2.seed")

SEED_IDS = {
    "CAMPUS_CS1": "11111111-1111-4111-8111-111111111101",
    "PRICE_TABLE_V1": "22222222-2222-4222-8222-222222222201",
    "AGENT_CS1": "33333333-3333-4333-8333-333333333301",
    "PRINTER_1": "44444444-4444-4444-8444-444444444401",
    "PRINTER_2": "44444444-4444-4444-8444-444444444402",
    "AI_DOC_1": "55555555-5555-4555-8555-555555555501",
}


def seed() -> None:
    with db.tx() as c:
        db.exec(
            """INSERT INTO price_table (id, version, valid_from, valid_to)
               VALUES (CAST(:id AS uuid), 'v1.0-default', '2026-01-01T00:00:00+07:00', NULL)
               ON CONFLICT (version) DO NOTHING""",
            {"id": SEED_IDS["PRICE_TABLE_V1"]},
            c,
        )
        tbl = db.one("SELECT id::text AS id FROM price_table WHERE version = 'v1.0-default'", None, c)
        assert tbl is not None
        table_id = tbl["id"]

        for grp in ("STUDENT", "LECTURER", "STAFF"):
            for size in ("A4", "A3"):
                for color_bool in (False, True):
                    for sides in (1, 2):
                        unit = tinh_don_gia_mac_dinh(
                            user_group=grp,
                            paper_size=size,
                            color="COLOR" if color_bool else "BW",
                            duplex=(sides == 2),
                        )
                        db.exec(
                            """INSERT INTO price_rule (table_id, reader_group, paper_size, color, sides, unit_price)
                               VALUES (CAST(:tid AS uuid), :grp, :sz, :col, :sides, :unit)
                               ON CONFLICT (table_id, reader_group, paper_size, color, sides) DO NOTHING""",
                            {
                                "tid": table_id,
                                "grp": grp,
                                "sz": size,
                                "col": color_bool,
                                "sides": sides,
                                "unit": unit,
                            },
                            c,
                        )

        db.exec(
            """INSERT INTO site_agent (id, campus_id, version, last_seen, online)
               VALUES (CAST(:id AS uuid), CAST(:cid AS uuid), '1.0.0-mock', now(), true)
               ON CONFLICT (id) DO NOTHING""",
            {"id": SEED_IDS["AGENT_CS1"], "cid": SEED_IDS["CAMPUS_CS1"]},
            c,
        )
        db.exec(
            """INSERT INTO printer (id, agent_id, qr_code, name, status, supports_color, supports_a3)
               VALUES
                   (CAST(:p1 AS uuid), CAST(:ag AS uuid), 'SLP1.CS1-T1-01', 'Tầng 1 · Máy 01', 'READY', true, true),
                   (CAST(:p2 AS uuid), CAST(:ag AS uuid), 'SLP1.CS1-T2-02', 'Tầng 2 · Máy 02 (đen trắng)', 'READY', false, false)
               ON CONFLICT (qr_code) DO NOTHING""",
            {
                "p1": SEED_IDS["PRINTER_1"],
                "p2": SEED_IDS["PRINTER_2"],
                "ag": SEED_IDS["AGENT_CS1"],
            },
            c,
        )

        db.exec(
            """INSERT INTO ai_document (id, title, version, valid_from, valid_to, storage_key)
               VALUES (CAST(:id AS uuid), 'Nội quy thư viện & hướng dẫn in ấn UTH', 'v1.0',
                       '2026-01-01T00:00:00+07:00', NULL, 'docs/noi-quy-thu-vien-v1.pdf')
               ON CONFLICT (id) DO NOTHING""",
            {"id": SEED_IDS["AI_DOC_1"]},
            c,
        )


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    seed()
    log.info("Đã nạp dữ liệu mẫu BE 2 (bảng giá v1.0-default + 2 máy in SLP1.CS1-* + 1 tài liệu AI).")
