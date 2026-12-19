# 03-in-an

Cổng tải file, chuyển PDF, đếm trang, báo giá, hàng đợi lệnh in, thu tiền theo lệnh qua BE 2, tờ miễn phí, hết hạn lệnh, hoàn tiền. UC-11 đến 16, 18.

- `domain/tinh-to.ts`: tính tờ, chia miễn phí/tính tiền, tiền trừ theo tờ thực in (hàm thuần).
- `domain/xu-ly-tep.ts`: nhận diện loại file theo byte đầu, quét virus (clamd), ảnh/Word → PDF, đếm trang. File in ra đúng là file PDF đã chuyển mà bạn đọc xem trước.
- `domain/lenh-in.service.ts`: vòng đời lệnh. Thu theo lệnh: `AWAITING_PAYMENT → HELD → RELEASED → PRINTING → COMPLETED/PARTIAL`, hoặc `CANCELLED / EXPIRED`. Ví (`PAYMENT_MODE=WALLET`): `PENDING_HOLD → HELD → ...`. Đổi trạng thái DB trước, gọi tiền BE 2 sau; lỗi thì `settlement = PENDING` và job gọi lại. In dở, hủy, hết hạn thì tự hoàn phần chưa in.
- `domain/quy-tac-hoan-tien.ts` + `domain/hoan-tien.service.ts`: hoàn thủ công, mỗi lệnh một lần, không vượt số tiền lệnh, không tự hoàn cho mình, cần log lỗi từ máy, hạn mức theo bạn đọc 30 ngày.
- `domain/in-an.job.ts`: hết hạn lệnh (5 phút), dọn file (1 phút).
