# Kế hoạch thực hiện BE 2 (Python 3.13 + FastAPI) – Nhóm 7

**Phạm vi:** `be2-vi-thanh-toan-ai/` và `.github/workflows/be2.yml` (không sửa file thuộc BE 1 hoặc FE).
**Nguyên tắc PM chốt:**
1. Dùng thống nhất **Python 3.13 + FastAPI + SQLModel + Alembic + uv** như BE 1 (không dùng Node.js).
2. **Mỗi tuần cả 5 thành viên đều có đầu việc rõ ràng, commit tiếng Anh và PR riêng**.
3. **Demo API hoạt động thật trên PostgreSQL 18 và không lỗi** ngay từ cuối Tuần 1.

## Phân công theo từng tuần

| Thành viên | Tuần 1 (Khung Python & Demo API chạy không lỗi) | Tuần 2 (Nghiệp vụ lõi P1 & nối BE 1) | Tuần 3 (Nghiệp vụ sâu & P2) | Tuần 4 (Tích hợp E2E & Nghiệm thu) |
| --- | --- | --- | --- | --- |
| **TV1 – Bảo (Nhóm trưởng)** | Khung FastAPI + 20 bảng Alembic + Seed + Auth/2FA + Audit Log + Phê duyệt SQ-07 + JOB-06 + CI `be2.yml` + `demo_api.py` (`feat/be2-python-w1-core`) | Review/merge PR TV2–TV5; nối thử `BE2_MODE=http` với BE 1 & Web quản trị; tinh chỉnh SQ-07 & cảnh báo UC-48 | Tích hợp callback `phe_duyet_registry` cho TV3, gắn `JOB-03` vào `app/lich.py`, xuất `openapi.json` | Kiểm tra bảo mật (2FA, CIDR, append-only), hiệu năng p95 < 500ms, tổng duyệt demo |
| **TV2 (Giá & Cổng thanh toán)** | Kiểm thử `POST /prices/quote`, `GET /prices/tables`, `POST /payments` + mở rộng unit test tính giá (`feat/be2-w1-pricing`) | CRUD bảng giá chống chồng ngày (UC-40), thanh toán MoMo/VietQR & thanh toán lại (UC-15) (`feat/be2-w2-payment`) | Webhook IPN ký số chống trùng (`payment_notification`), báo BE 1 qua `be1_client` & gọi ghi sổ cái TV3 | E2E luồng thanh toán in ấn & nộp phạt cùng BE 1 |
| **TV3 (Sổ cái, Hoàn tiền & Đối soát)** | Kiểm thử `GET /ledger`, `POST /payments/{ref}/refunds`, khóa ví `403 WALLET_DISABLED` + unit test hoàn tiền (`feat/be2-w1-ledger`) | Hoàn tiền thủ công `POST /refunds` (UC-33), hạn mức `refund_limit`, móc duyệt qua `phe_duyet_registry` (`feat/be2-w2-refund`) | Đối soát hằng ngày `JOB-03`, xử lý giao dịch lệch `UNMATCHED` & xuất Excel/PDF (UC-51..53) | E2E hoàn tiền SQ-07 & kiểm tra bất biến `ledger_entry` 10 năm |
| **TV4 (Máy in & Site Agent)** | Hoàn thiện CRUD máy in, kiểm thử `GET /printers/by-qr/{qr}` & `POST /printers/{id}/jobs` (`feat/be2-w1-printer`) | Đăng ký & heartbeat `site_agent`, quản lý trạng thái máy in & mã QR `SLP1.*` (`feat/be2-w2-agent`) | Site Agent Python kết nối outbound + Mock Printer Adapter bắn `DONE/JAM/OUT_OF_TONER` về BE 1 (SQ-04) | E2E nhả lệnh bằng QR từ BE 1 -> BE 2 -> Agent giả lập |
| **TV5 (Kiểm thử, Hỗ trợ & Trợ lý AI)** | Hoàn thiện `POST/GET /support-tickets`, `GET /assistant/documents` + kiểm thử smoke demo (`feat/be2-w1-smoke-ticket`) | Bộ test nghiệm thu P1 (`AT-04..AT-09`: giá, thanh toán, idempotency, hoàn tiền, duyệt, 2FA) (`feat/be2-w2-tests`) | Phiếu hỗ trợ tầng 1–2 (UC-19, 35, 36, 60) và Trợ lý AI RAG nội bộ (UC-20, 21, 46) | Full regression `bash scripts/test.sh` & chốt `openapi.json` |

## Phạm vi file sở hữu (không sửa chéo để tránh xung đột Git)

- **TV1:** `app/core/`, `app/chung/`, `app/ho_tro_van_hanh/domain/{audit_service,phe_duyet_service}.py`, `app/ho_tro_van_hanh/api/{audit_routes,phe_duyet_routes,van_hanh_routes}.py`, `app/alembic/`, `.github/workflows/be2.yml`.
- **TV2:** `app/bang_gia_so_cai/domain/tinh_gia.py`, `app/bang_gia_so_cai/api/bang_gia_routes.py`, `app/cong_thanh_toan/api/thanh_toan_routes.py`.
- **TV3:** `app/bang_gia_so_cai/api/vi_so_cai_routes.py`, `app/cong_thanh_toan/api/hoan_tien_routes.py`.
- **TV4:** `app/ho_tro_van_hanh/api/may_in_routes.py` (+ thư mục `site_agent/`).
- **TV5:** `app/tro_ly_ai/`, `app/ho_tro_van_hanh/api/ho_tro_routes.py`, `tests/`.
