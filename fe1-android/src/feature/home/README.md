# Tích hợp Home

Route `src/app/(tabs)/index.tsx` xuất `HomeScreen`. Home dùng phiên của TV1 và QueryClient chung. Khi đổi tài khoản, AuthContext xóa cache và Home remount theo `user.id` để đóng các bảng đang mở.

## Điều hướng hiện tại

| Thao tác | Đích |
| --- | --- |
| Avatar | `/profile` |
| Thẻ QR | `QrPassCard` của TV1 trong `HomeSheet`, unmount khi đóng |
| Tra cứu, quét mã và banner | `/library` không tham số |
| Chọn đầu sách | Xem nhanh dữ liệu từ `useBooks()`, có nút mở `/library` |
| In tài liệu hoặc chạm hạn mức | `/printing` |
| Thanh toán | `/wallet` |
| Chuông trong mock | `/wallet` với `{ view: "notices" }`, chấm xanh khi có thông báo chưa đọc |
| Chuông trong API | Nhắc hạn trả sách từ BE1, không có huy hiệu chưa đọc |

## Hợp đồng cần thống nhất với TV2

TV2 cần xác nhận route và tên tham số trước khi Home gửi chúng. Đề xuất cho `/library` là `action=search` để focus ô tra cứu, `action=scan` để mở máy quét và `action=detail&titleId=…` để xem đầu sách. Giá trị `titleId` lấy từ `Book.id`, không dùng ISBN hoặc mã bản sao. Đây là đề xuất, chưa triển khai trong router.

- Nối thao tác tra cứu tại `HomeSearchBar`, hai nút quét dùng chung callback `onScan` từ `HomeScreen`. Khi có route chi tiết, thay `onSelect` của `FeaturedBooks` tại `HomeScreen`.
- Danh mục dùng `useBooks()` của TV2. Home lấy tối đa tám đầu sách theo thứ tự trả về. Cần thống nhất trường URL bìa trước khi bỏ hình minh họa.
- Khi có hook mượn sách chính thức, thay `useHomeLoans` trong `hooks/useHomeData.ts`. Giữ ba danh sách `open`, `upcoming`, `overdue`. Giá trị `null` nghĩa là chưa có nguồn dữ liệu. Danh sách trống nghĩa là đã tải được và không có lượt mượn tương ứng.
- BE1 cung cấp `GET /me/loans?status=open`. Dùng thêm `due_within=3` nếu có lượt chưa quá hạn. Bộ lọc này bao gồm cả sách quá hạn, nên Home đối chiếu ID và cờ `overdue` để tránh đếm hai lần. Hiển thị `due_date` dưới dạng ngày lịch.

## TV3 và TV4

- Dùng `useFreeQuota()` của TV3. Đọc trực tiếp `eligible` và `remaining`. Việc hủy, tạo lệnh in và làm mới sau thanh toán dùng cơ chế vô hiệu hóa cache của các module sở hữu dữ liệu.
- `NoticeBell` trong `HomeHeader` dùng `useUnreadNoticeCount()` của TV4. TV4 quản lý trạng thái đã đọc và cache theo tài khoản với key `["payment", id, "notices"]`. Khi nhấn chuông, Home gọi `router.navigate({ pathname: "/wallet", params: { view: "notices" } })`.
- Hiện `notification.service.ts` chỉ hỗ trợ mock. Khi TV4 hỗ trợ đọc và đánh dấu thông báo qua API, dùng `NoticeBell` cho cả hai chế độ và giữ nhắc hạn trong phần hoạt động. Không suy số thông báo từ lượt mượn.
- Trên web, nếu chuyển thẳng từ Thông báo về tab Trang chủ rồi chọn Thanh toán, URL là `/wallet` nhưng Ví vẫn hiển thị Thông báo. Khi demo, dùng nút Quay lại trong Thông báo để về màn hình chính của Ví. Cần TV4 hỗ trợ mở màn hình chính tường minh, ví dụ `view=home`. Home chưa gửi tham số này.

## Kiểm tra đồng bộ trước demo

1. Đăng nhập sinh viên, xem hồ sơ, mở và đóng thẻ QR. Trong mock, dữ liệu mượn chưa có nguồn nên Home hiện “Chưa có dữ liệu mẫu”.
2. Vào Thư viện rồi trở về trong thời gian cache còn mới. Không phát sinh yêu cầu danh mục trùng. Khi dữ liệu đã cũ, trở về Home sẽ tải lại. Có thể dùng “Xem tất cả” → “Làm mới” trên web hoặc kéo xuống trên di động.
3. Kiểm tra `0 tờ` khi `eligible=true`, `remaining=0` và “Không áp dụng” khi `eligible=false`. Thử lỗi mạng và nút thử lại.
4. Đăng xuất rồi đăng nhập tài khoản khác. Kiểm tra tên, nhóm, avatar và dữ liệu mượn theo tài khoản mới.
5. Trong mock, mở chuông, đọc thông báo rồi quay về Home để kiểm tra chấm chưa đọc. Đổi sang giảng viên và kiểm tra danh sách trống.
