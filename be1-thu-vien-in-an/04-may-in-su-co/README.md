# 04-may-in-su-co

Nhả lệnh bằng QR dán trên máy in, nhận sự kiện in từ BE 2, chế độ sự cố rút gọn. UC-14, 45, 50.

Agent tại cơ sở, adapter theo hãng máy in, danh sách máy và QR dán trên máy thuộc **BE 2**. Phần này chỉ giữ quy tắc phía BE 1.

- `domain/nha-lenh.service.ts`: `POST /print-jobs/release`. App quét QR `SLP1.<mã máy>`, BE 1 hỏi BE 2 máy nào, kiểm tra mạng thư viện, chuyển các lệnh `HELD` hợp máy (màu, khổ giấy) sang `RELEASED` trong một transaction rồi nhờ BE 2 đẩy xuống máy. BE 2 lỗi thì trả lệnh về `HELD`.
- `api/quan-tri-su-co.controller.ts` (`CongMayInController`): `POST /internal/print-jobs/events`, BE 2 chuyển sự kiện in từ agent. Chống trùng theo `event_id`, sự kiện từ máy khác máy đã nhả bị từ chối.
- `domain/su-co.service.ts`: quản trị bật/tắt sự cố, mặc định tự tắt sau 1 giờ (đã chốt), 20 tờ/người; báo cáo sau sự cố.
- `src/chung/mang-thu-vien.ts`: giới hạn theo dải IP Wi-Fi thư viện (bảng `campus.self_service_networks`), test ở `tests/mang-thu-vien.spec.ts`.
- Công tắc cục bộ và in offline đầy đủ để bản 1.5.
