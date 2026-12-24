# Smart-Lib BE 2 — Node.js 22 (Nhóm 7 · v1.1)

Khung lõi hoàn chỉnh & phần **Thành viên 1 (Nhóm trưởng)** cho BE 2, đã đối chiếu trực tiếp với mã nguồn thật của BE 1 (`be1-thu-vien-in-an/app/core/{bao_mat.py,audit.py,config.py}` và `app/chung/be2/{client.py,http.py,fake.py}`), **SRS v1.0**, **DatabaseDiagram_ThuVien.pdf**, **ERD 3.5b**, **Class Diagram CL-2.5b**, **Activity AD-34/43/48** và **Sequence SQ-07**.

## 1. Thành viên 1 đã hoàn thành (đáp ứng đủ UC, Class, Sequence & BE 1 thật)

- **Tương thích 100% BE 1 (FastAPI Python):**
  - **JWT (`auth.js`):** kiểm tra `typ === 'access'` (chặn dùng refresh token), đọc đúng claim `sub`, `grp`, `role`, `cps`, `nets`, `mfa`, `ver`, `staff_since`; ép hạn phiên nhân sự 12 giờ (`BR-16`), kiểm tra dải CIDR mạng nhân sự (`nets`), và trả `401 MFA_REQUIRED` khi chưa 2FA (`FR-01.3`, `AT-14`).
  - **Audit Outbox Idempotency (`auditRoutes.js` / `auditRepo.js`):** `POST /audit-logs` hỗ trợ header `Idempotency-Key` mà `audit_outbox` worker (`gui_bu`) của BE 1 gửi khi retry, trả `200` + header `Idempotent-Replayed: true` thay vì tạo bản ghi trùng.
  - **8 hàm gọi BE 1 trong `be1Client.js`:** có sẵn đầy đủ 8 endpoint `/internal/*` thật của BE 1 (`getUserInternal`, `getPrintJobInternal`, `notifyPrintJobPaymentSucceeded/Failed`, `notifyFinePaymentSucceeded`, `checkPrintJobRefund`, `recordPrintJobRefund`, `sendPrinterEvents`).
  - **Không đụng cổng BE 1 khi chạy chung Docker:** container BE 2 mở cổng nội bộ `8000` (khớp `BE2_BASE_URL=http://be2:8000`) và map ra host ở **`localhost:3002`** (khớp default `config.py` BE 1, không đụng BE 1 ở `localhost:8000`).
- **Domain Entities theo Class Diagram (`CL-2.5b`):** `AuditLogEntry` (bất biến / append-only) & `ApprovalRequest` (state machine + phân quyền duyệt + chặn tự duyệt).
- **UC-34, UC-43, SQ-07 (Module Phê duyệt chung):** `POST /approvals`, `GET /approvals`, `GET /approvals/:id`, `POST /approvals/:id/decision`, `POST /approvals/:id/retry-execution` (chạy lại callback khi lỗi), `POST /approvals/:id/cancel`. Hỗ trợ đồng thời: (1) local handler từ `handlerRegistry.js` cho TV3, (2) luồng SQ-07 sang `POST /internal/print-jobs/{id}/refunds` của BE 1, (3) callback nội bộ `/internal/*`.
- **UC-48, AD-48 (Audit Log & Cảnh báo):** `POST /audit-logs`, `GET /audit-logs`, `GET /audit-logs/alerts`, `GET /audit-logs/:id` + trigger PostgreSQL append-only 24 tháng (`audit_log`) & 10 năm (`ledger_entry`).
- **UC-22, UC-49, JOB-06 (Dữ liệu cá nhân):** `/internal/users/:userId/privacy-export`, `/internal/users/:userId/anonymize`, `/internal/jobs/retention/run` + `node-cron` dùng `pg_try_advisory_lock`.
- **20 bảng Pilot PostgreSQL 18 (`migrations/001` & `002`):** đúng 119 cột, 17 khóa ngoại nội bộ (bỏ 3 bảng ví ngoài pilot) + `seed.js` idempotent.

## 2. Cách chạy nhanh

### Chạy bằng Docker Compose (không sửa `compose.yml` của BE 1)
```bash
cp .env.example .env    # Windows: copy .env.example .env
# Sửa JWT_SECRET & SERVICE_TOKEN khớp file .env của BE 1
docker compose -f compose.be2.yml up --build
```
- Swagger UI: `http://localhost:3002/docs`
- Healthcheck: `http://localhost:3002/health/ready`
- Khi chạy chung cụm với BE 1 + Web:
  ```bash
  docker compose -f compose.yml -f be2-vi-thanh-toan-ai/compose.be2.yml up --build
  ```

### Chạy trực tiếp Node.js 22 (khi đã có PostgreSQL ở cổng 5433)
```bash
npm install
npm run db:setup
npm test
npm run dev
```

## 3. Phân vùng thư mục cho 5 TV & Quy tắc GitHub

Xem chi tiết quy trình nhánh, commit tiếng Anh và Pull Request tại [`CONTRIBUTING_GIT.md`](./CONTRIBUTING_GIT.md).

| Thành viên | Nhánh Git đề xuất | File/Thư mục sở hữu (không sửa file người khác) |
| :--- | :--- | :--- |
| **TV1 (Trưởng nhóm)** | `feat/be2-tv1-core-approval-audit` | `src/core/`, `migrations/`, `scripts/`, `openapi/`, `04-ho-tro-van-hanh/{api/approvalRoutes.js,auditRoutes.js,adminOpsRoutes.js,data/,domain/}` |
| **TV2 (Giá & Thanh toán)** | `feat/be2-tv2-pricing-payment` | `01-bang-gia-vi-so-cai/api/priceStubRoutes.js`, `02-cong-thanh-toan/api/paymentStubRoutes.js` |
| **TV3 (Sổ cái, Hoàn tiền, Đối soát)** | `feat/be2-tv3-ledger-refund-recon` | `01-bang-gia-vi-so-cai/api/walletStubRoutes.js`, `02-cong-thanh-toan/api/refundStubRoutes.js` |
| **TV4 (Máy in & Agent)** | `feat/be2-tv4-printer-agent` | `04-ho-tro-van-hanh/api/printerStubRoutes.js` |
| **TV5 (Test P1, Hỗ trợ & AI P2)** | `feat/be2-tv5-tests-support-ai` | `03-tro-ly-ai/`, `04-ho-tro-van-hanh/api/ticketStubRoutes.js`, `tests/` |
