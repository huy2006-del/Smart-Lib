# Smart-Lib
Thư viện thông minh UTH

## Khung thư mục dự án

Mỗi khối chia đúng 4 phần. Bên trong mỗi phần là khung nhỏ, team tự phát triển thêm.
Mã UC-xx khớp tài liệu Phân tích yêu cầu theo actor.

| Khối | Trạng thái | Công nghệ |
| --- | --- | --- |
| BE 1 | Đã có code, xem [be1-thu-vien-in-an/README.md](be1-thu-vien-in-an/README.md) | Node.js 22, NestJS, PostgreSQL |
| BE 2, FE | Khung thư mục | Chưa chọn |

Phân công theo BRD v1.1: agent máy in, adapter theo hãng, QR dán trên máy, thanh toán theo lệnh và đối soát thuộc BE 2. BE 1 giữ hàng đợi lệnh in, quy tắc nhả lệnh, chế độ sự cố và tích hợp phần mềm thư viện cũ qua SIP2/API.

```
be1-thu-vien-in-an/   BE 1 – Thư viện lõi và In ấn
  01-dinh-danh-phan-quyen/
    api/  domain/  data/  tests/
  02-thu-vien/
    api/  domain/  data/  tests/
  03-in-an/
    api/  domain/  data/  tests/
  04-may-in-su-co/
    api/  domain/  data/  tests/
be2-vi-thanh-toan-ai/   BE 2 – Ví, Thanh toán và Trợ lý AI
  01-bang-gia-vi-so-cai/
    api/  domain/  data/  tests/
  02-cong-thanh-toan/
    api/  domain/  data/  tests/
  03-tro-ly-ai/
    api/  domain/  data/  tests/
  04-ho-tro-van-hanh/
    api/  domain/  data/  tests/
fe1-android/   FE 1 – App Android (bạn đọc)
  01-thu-vien/
    screens/  components/  state/  services/
  02-in-an/
    screens/  components/  state/  services/
  03-vi-tai-khoan/
    screens/  components/  state/  services/
  04-tro-ly-ai/
    screens/  components/  state/  services/
fe2-ios/   FE 2 – App iOS (bạn đọc)
  01-thu-vien/
    screens/  components/  state/  services/
  02-in-an/
    screens/  components/  state/  services/
  03-vi-tai-khoan/
    screens/  components/  state/  services/
  04-tro-ly-ai/
    screens/  components/  state/  services/
fe3-web-quan-tri/   FE 3 – Web quản trị (thủ thư, quản trị viên)
  01-thu-vien/
    screens/  components/  state/  services/
  02-in-an/
    screens/  components/  state/  services/
  03-vi-tai-khoan/
    screens/  components/  state/  services/
  04-tro-ly-ai/
    screens/  components/  state/  services/
```
