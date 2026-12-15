# 02-thu-vien

Đầu sách, bản sách, kệ, mượn/trả/gia hạn/đặt trước, chính sách mượn, phạt, nhắc hạn, đồng bộ quầy offline, báo cáo, tích hợp phần mềm thư viện cũ. UC-04 đến 10, 30, 31, 41.

- `domain/quy-tac-muon.ts`: quy tắc thuần (điều kiện mượn, gia hạn, phạt). Sửa quy tắc ở đây trước, test ở `tests/quy-tac-muon.spec.ts`.
- `domain/muon-tra.service.ts`: SQ-02, khóa bản sách và bạn đọc trong transaction. Khi `ILS_MODE` khác `NONE` thì hỏi phần mềm cũ trước, BE 1 chỉ ghi bản sao.
- `domain/phat.service.ts`: phạt, thu qua MoMo/VietQR (hoặc ví), đồng bộ phí từ phần mềm cũ, báo lại khi đã thu.
- `domain/dat-truoc.service.ts`: hàng đợi đặt trước, giữ sách khi trả.
- `domain/nhac-han.job.ts`: SQ-11, chạy 7:00 giờ VN.
- `domain/dong-bo-offline.service.ts`: SQ-09.
- `data/tich-hop/`: hợp đồng `ThuVienNgoai` và 2 adapter `sip2.adapter.ts`, `rest.adapter.ts`. Test giao thức ở `tests/sip2.spec.ts`.
- `api/khong-tich-hop.guard.ts`: chặn API quầy, danh mục, đặt trước, báo mất khi phần mềm cũ quản lý (409 `MANAGED_BY_ILS`).
