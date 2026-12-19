# BE 2 – Ví, Thanh toán và Trợ lý AI

| Phần | Phạm vi |
| --- | --- |
| 01-bang-gia-vi-so-cai | Bảng giá có ngày hiệu lực, sổ cái chỉ ghi thêm. Ví nội bộ và hold/capture/release để sau, chỉ làm khi có giấy phép NHNN. UC-18, 40. |
| 02-cong-thanh-toan | Thu theo từng lệnh in và phạt qua MoMo, VietQR động; idempotency; hoàn tiền về đúng phương thức đã trả; đối soát hằng ngày. UC-15, 17, 33, 44. |
| 03-tro-ly-ai | Mô hình chạy trong nước, vector DB, quản lý tài liệu AI, giới hạn câu hỏi, đánh giá câu trả lời. UC-20, 21, 46. |
| 04-ho-tro-van-hanh | Agent máy in tại cơ sở, adapter theo hãng, danh sách máy và QR dán trên máy, mã hóa file phía agent; báo sự cố, chuyển tầng 2, phê duyệt, cảnh báo hoàn tiền bất thường, báo cáo. UC-14, 19, 34, 35, 36, 37, 42, 43, 48, 60. |

Mỗi phần có: api, domain, data, tests.

## API BE 2 phải cung cấp cho BE 1

BE 1 đã viết sẵn phía gọi ở `be1-thu-vien-in-an/src/chung/be2/` (có bản giả lập để chạy thử). Header `X-Service-Token`, lệnh tiền có `Idempotency-Key`.

| BE 2 cung cấp | Việc |
| --- | --- |
| `POST /prices/quote` | Báo giá lệnh in |
| `POST /payments` | Tạo giao dịch MoMo/VietQR cho lệnh in hoặc phạt |
| `POST /payments/{ref}/refunds` | Hoàn tiền một phần hoặc toàn bộ |
| `GET /printers/by-qr/{qr}` | Tra máy từ QR dán trên máy (`SLP1.<mã máy>`) |
| `POST /printers/{id}/jobs` | Nhận lệnh đã nhả, đẩy xuống agent |
| `POST /audit-logs` | Ghi nhật ký |

BE 2 gọi lại BE 1: `/internal/payments/print-jobs/:id/succeeded|failed`, `/internal/payments/fines/:id/succeeded`, `/internal/print-jobs/events` (sự kiện in từ agent), `/internal/print-jobs/:id/refund-check` và `/refunds`.

Bản 1.5: công tắc cục bộ và in offline đầy đủ trên agent.
