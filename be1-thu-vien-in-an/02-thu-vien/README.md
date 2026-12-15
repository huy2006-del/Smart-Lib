# 02-thu-vien

Đầu sách, bản sách, kệ, mượn/trả/gia hạn/đặt trước, chính sách mượn, phạt, nhắc hạn, đồng bộ quầy offline, báo cáo. UC-04 đến 10, 30, 31, 41.

- `domain/quy-tac-muon.ts`: quy tắc thuần (điều kiện mượn, gia hạn, phạt). Sửa quy tắc ở đây trước, test ở `tests/quy-tac-muon.spec.ts`.
- `domain/muon-tra.service.ts`: SQ-02, khóa bản sách và bạn đọc trong transaction.
- `domain/dat-truoc.service.ts`: hàng đợi đặt trước, giữ sách khi trả.
- `domain/nhac-han.job.ts`: SQ-11, chạy 7:00 giờ VN.
- `domain/dong-bo-offline.service.ts`: SQ-09.
