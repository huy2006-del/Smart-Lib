# Trang Tổng quan — FE3 Smart-Lib

Dựa trên nhánh feat/fe3-tong-quan, commit 43ae58edc20f78688058d1efa1aaeaee0ad738c9.

## Cài đặt

Sao chép nguyên thư mục 00-tong-quan vào C:\Smart-Lib\fe3-web-quan-tri\src.
Không chép đè các module khác. Không thay đổi Backend, chung/ hay đăng nhập.

## Dòng menu gửi người tích hợp App.tsx

Import:

    import { TongQuan } from './00-tong-quan/screens/TongQuan'

Thêm phần tử vào mảng MENU (ChartColumn có sẵn trong import lucide-react của App.tsx):

    { id: 'tong-quan', ten: 'Tổng quan', icon: ChartColumn, nhom: 'Tổng quan', vaiTro: ['LIBRARIAN', 'SUPPORT_L2', 'ACCOUNTANT'], ve: (p) => <TongQuan vaiTro={p.role} /> },

App đã cho ADMIN xem mọi mục. Nếu muốn Tổng quan là trang mặc định sau đăng nhập, người tích hợp đặt mục này đầu MENU. App.tsx điều hướng theo id, không cần thêm React Router. Chỉ ghép tạm App.tsx để thử trên máy cá nhân; không commit thay đổi App.tsx nếu người tích hợp giữ trách nhiệm file này.

## Nguồn số liệu

- Mượn, trả, quá hạn: GET /admin/reports/library, from = to = hôm nay, campus_id là cơ sở đang chọn.
- Lệnh in hôm nay: GET /admin/print-jobs, cùng ngày và cơ sở, mọi trạng thái. API giới hạn tối đa 500 dòng; khi đủ 500 hiển thị ≥500.
- Treo: GET /admin/print-jobs/stuck, lọc cơ sở đang chọn. BE tính lệnh đã nhả quá hai giờ chưa có kết quả.
- Sự cố: GET /admin/incidents?campus_id=..., chỉ đợt chưa đóng, chưa đến auto_end_at (bao gồm đợt toàn hệ thống áp dụng tại cơ sở).
- Ngày lấy bằng ngayIso của FE3 để khớp bộ lọc ngày ở màn Báo cáo và Lệnh in.
- Thủ thư chỉ chọn cơ sở được gán trong /me; các vai trò khác chọn cơ sở như màn Lệnh in.
- Mỗi nguồn tải độc lập; từng ô hiển thị lỗi, trạng thái đang tải hoặc số thực. Không thay lỗi bằng số 0. Nút Tải lại và tự tải mỗi 60 giây.
- Phạm vi số liệu là một cơ sở (không tổng hợp toàn hệ thống), để đối chiếu cùng bộ lọc.
- Các API được giữ nguyên; nếu API giới hạn dữ liệu thì dashboard không thể vượt giới hạn đó.

## Kiểm tra

Từ fe3-web-quan-tri:

    npm ci
    npm run build
    npm run test:e2e

Để chạy test logic đơn giản bằng Node 22 trở lên:

    node --experimental-strip-types src/00-tong-quan/services/chi-so.test.mjs

Sau khi menu được tích hợp, kiểm tra trên giao diện:
1. ADMIN và LIBRARIAN thấy 6 ô; SUPPORT_L2 thấy 3 (in, treo, sự cố); ACCOUNTANT thấy 2 (in, sự cố). Không gọi API bị cấm.
2. Chọn cùng cơ sở và cùng ngày ở Tổng quan và Báo cáo; đối chiếu mượn, trả, quá hạn.
3. Mở Lệnh in, chọn cùng cơ sở và ngày, chọn Mọi trạng thái; đối chiếu số dòng và lệnh treo.
4. Đối chiếu sự cố còn mở áp dụng ở cơ sở đang chọn (bao gồm ALL).
5. Thử chặn riêng một API bằng DevTools; ô lỗi phải báo lỗi, các ô khác vẫn có dữ liệu. Bỏ chặn, nhấn Tải lại.
6. Đổi cơ sở; số liệu cơ sở cũ không được hiển thị dưới tên cơ sở mới. Kiểm tra giao diện hẹp.

Kiểm tra logic bằng Node đã chạy qua. Build và E2E trên cụm Docker chưa chạy được trong môi trường soạn thảo vì không có dependency npm đầy đủ và Docker; cần chạy thực tế trên máy dự án trước khi nộp PR.
