# Quy tắc GitHub cho Nhóm 7 (BE 2)

Tuân thủ đúng quy định của dự án Smart-Lib:

1. **Mỗi thành viên làm việc trên nhánh riêng** (tuyệt đối KHÔNG push trực tiếp vào `main`):
   - TV1 (Nhóm trưởng): `feat/be2-tv1-core-approval-audit`
   - TV2 (Bảng giá & Thanh toán): `feat/be2-tv2-pricing-payment`
   - TV3 (Sổ cái, Hoàn tiền & Đối soát): `feat/be2-tv3-ledger-refund-recon`
   - TV4 (Máy in & Site Agent): `feat/be2-tv4-printer-agent`
   - TV5 (Test tự động, Hỗ trợ & AI): `feat/be2-tv5-tests-support-ai`

2. **Luôn pull `main` mới nhất trước khi bắt đầu hoặc tích hợp chức năng:**
   ```bash
   git checkout main
   git pull origin main
   git checkout -b feat/be2-tv1-core-approval-audit
   ```

3. **Commit thường xuyên theo từng phần việc** (không dồn cuối tuần), **tiêu đề commit viết bằng tiếng Anh** theo chuẩn Conventional Commits:
   - `feat(be2): add PostgreSQL pilot migrations for 20 tables`
   - `feat(be2): implement JWT auth and MFA middleware matching BE1`
   - `feat(be2): implement idempotent audit log and anomaly alerts (UC-48)`
   - `feat(be2): implement approval workflow and SQ-07 callback execution (UC-34, UC-43)`
   - `test(be2): add unit and HTTP contract integration tests for TV1`

4. **Không tự ý sửa/xóa code của thành viên khác** (mỗi TV chỉ sửa trong file/thư mục được phân công ở `README.md`).

5. **Tạo Pull Request & báo nhóm trưởng review:**
   - Push nhánh riêng lên GitHub, mở Pull Request vào `main`, mô tả rõ UC/API đã làm và kết quả `npm test`.
   - Nhắn link PR vào nhóm để nhóm trưởng kiểm tra rồi merge (KHÔNG tự ý merge).
