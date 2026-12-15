# 03-in-an

Cổng tải file, chuyển PDF, đếm trang, báo giá, hàng đợi lệnh in, gọi BE 2 để giữ/trừ tiền, tờ miễn phí, hết hạn lệnh. UC-11 đến 16, 18.

- `domain/tinh-to.ts`: tính tờ, chia miễn phí/tính tiền, tiền trừ theo tờ thực in (hàm thuần).
- `domain/xu-ly-tep.ts`: nhận diện loại file theo byte đầu, quét virus (clamd), ảnh/Word → PDF, đếm trang.
- `domain/lenh-in.service.ts`: vòng đời lệnh `PENDING_HOLD → HELD → RELEASED → PRINTING → COMPLETED/PARTIAL`, hoặc `HOLD_FAILED / CANCELLED / EXPIRED`. Đổi trạng thái DB trước, gọi tiền BE 2 sau; lỗi thì `settlement = PENDING` và job gọi lại.
- `domain/in-an.job.ts`: hết hạn lệnh (5 phút), dọn file (1 phút).
