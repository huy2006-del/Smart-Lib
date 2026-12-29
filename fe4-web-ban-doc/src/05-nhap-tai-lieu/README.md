# 05 – Nhập tài liệu (web bạn đọc)

UC-11, UC-16: gộp 2–30 ảnh thành PDF, xem trước tệp, xem chi tiết lệnh in.

| Màn | File | Đường dẫn |
| --- | --- | --- |
| Gộp ảnh | `screens/GopAnh.tsx` | `#/nhap-tai-lieu` |
| Xem trước tệp | `screens/XemTruocTep.tsx` | `#/nhap-tai-lieu/<id tệp>` |
| Lệnh in của tôi | `screens/DanhSachLenh.tsx` | `#/lenh-in` |
| Chi tiết lệnh in | `screens/ChiTietLenh.tsx` | `#/lenh-in/<id hoặc mã P-xxxxx>` |

## Gắn vào `App.tsx`

```tsx
import { NhapTaiLieu } from './05-nhap-tai-lieu/NhapTaiLieu'
import { useLaNhapTaiLieu } from './05-nhap-tai-lieu/duong-dan'

// Trong App(), đặt cùng các hook khác, trước dòng `if (!phien) return ...`
const laNhapTaiLieu = useLaNhapTaiLieu()

// Menu, trong <header>, trước <div className="right">
<a className="btn btn-ghost btn-sm" href="#/nhap-tai-lieu">In ảnh</a>

// Thay dòng <TaiKhoan key={phien.user.id} />
{laNhapTaiLieu ? <NhapTaiLieu key={phien.user.id} /> : <TaiKhoan key={phien.user.id} />}
```

Gắn xong thì đổi `TRANG` trong `tests-e2e/nhap-tai-lieu.spec.ts` thành `'/'`, rồi xóa `xem-thu.html` và `xem-thu.tsx`.

## Nối với phần 03 In ấn

- Truyền `duongIn` để hiện nút "Tiếp tục in" ở màn xem trước, ví dụ `<NhapTaiLieu duongIn={(id) => `#/in-an/${id}`} />`.
- Nơi khác muốn mở chi tiết lệnh thì liên kết tới `#/lenh-in/<id>`.

## Chạy riêng khi chưa gắn

`npm run dev`, đăng nhập ở http://localhost:5174, rồi mở http://localhost:5174/src/05-nhap-tai-lieu/xem-thu.html trong cùng tab.

## Chưa làm

Lấy tệp từ Google Drive: cần Google Client ID của trường. API `POST /print-files/google-drive` của BE 1 đã có.
