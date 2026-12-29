# Module 02 - In ấn, máy in và sự cố (TV3 - FE1 Android)

Module thuộc phần **In ấn** trên app `fe1-android` (dùng giao diện chuẩn theo theme chung `src/shared/theme/index.ts`).

## Các màn hình & chức năng đã hoàn thiện
1. **In ấn (`PrintingScreen.tsx`)**
   - Hiển thị hạn mức tờ miễn phí tháng hiện tại (`GET /me/free-quota`) và banner chế độ sự cố theo cơ sở (`GET /incidents/active`).
   - Chọn tệp thật trên máy bằng `expo-document-picker`, chụp 1 hoặc nhiều trang tài liệu bằng `expo-camera` (`DocumentCameraModal.tsx`), xử lý kích thước & upload binary lên S3 bằng `expo-file-system`.
   - Upload S3 gửi đầy đủ `upload_headers` từ BE1 và **không** gửi kèm `Authorization` token.
   - Gộp nhiều ảnh JPG/PNG thành 1 file PDF qua `POST /print-files/merge-images`.
   - Nhập tài liệu Google Drive qua `POST /print-files/google-drive` khi đã cấu hình `EXPO_PUBLIC_GOOGLE_DRIVE_CLIENT_ID`.
   - Xử lý đủ trạng thái file `PROCESSING` / `READY` / `REJECTED` và hiển thị rõ lý do từ chối từ BE1.

2. **Tùy chọn in & báo giá (`PrintOptionsScreen.tsx`)**
   - Xem trước bản PDF thật (`GET /print-files/{id}/preview`, tải về cache bằng `expo-file-system` để mở native preview trên Android hoặc mở trình duyệt).
   - Khóa nút gửi lệnh khi vừa thay đổi tùy chọn mà chưa nhận được báo giá mới.
   - Tự xử lý khi báo giá hết hạn hoặc cũ (`QUOTE_EXPIRED`, `QUOTE_STALE`, `QUOTE_USED`) và tự gọi lại báo giá mới.
   - Giá tiền, số tờ miễn phí và hạn mức sự cố lấy hoàn toàn từ BE1.

3. **Chi tiết & theo dõi lệnh in (`PrintJobDetailScreen.tsx`)**
   - Tự cập nhật trạng thái lệnh bằng React Query polling và tự tải lại khi quay về từ trang thanh toán (`AppState`).
   - Đếm ngược thời hạn giữ lệnh / thanh toán theo `expires_at` của BE1.
   - Hiển thị chính xác số tờ đã in, số tờ in thiếu (`PARTIAL`) và trạng thái hoàn tiền thực tế (chỉ báo đã hoàn tiền khi BE xác nhận `amount_refunded > 0`).
   - Hỗ trợ tiếp tục thanh toán lệnh `AWAITING_PAYMENT` (giữ nguyên dữ liệu `payment` tương thích với module Ví của TV4, hỗ trợ mở tab Ví để thanh toán).

4. **Quét QR máy in (`QrReleaseScreen.tsx`)**
   - Tích hợp camera quét QR thật bằng `expo-camera`, xin quyền camera, khóa quét trùng mã & chống gửi trùng bằng `Idempotency-Key`.
   - Kiểm tra Wi-Fi thư viện (`GET /campuses/current`), cơ sở, lệnh sẵn sàng in và lý do bỏ qua từng lệnh; vẫn giữ nhập mã QR thủ công.

5. **Báo sự cố (`ReportIncidentScreen.tsx`)**
   - Tích hợp `POST /support-tickets` của BE2, hiển thị mã phiếu thật từ Backend và tuyệt đối không gửi nội dung tệp in của người dùng.

## Biến môi trường khi chạy chế độ `api`
- `EXPO_PUBLIC_DATA_MODE=api`
- `EXPO_PUBLIC_API_BASE_URL`: URL của BE1 (vd `http://<ip-may>:8000`)
- `EXPO_PUBLIC_BE2_BASE_URL` *(tùy chọn)*: URL của BE2 cho `POST /support-tickets` (nếu bỏ trống sẽ dùng chung `EXPO_PUBLIC_API_BASE_URL` khi đi qua reverse proxy).
- `EXPO_PUBLIC_GOOGLE_DRIVE_CLIENT_ID` *(tùy chọn)*: OAuth Client ID để bật đăng nhập Google Drive.

## Ghi chú cần phối hợp với BE1 & BE2
1. **BE1 (`GET /print-jobs/{id}`)**: Hiện API chi tiết lệnh in chưa trả kèm object `payment` (`payment_ref`, `pay_url`, `qr_content`, `expires_at`) cho lệnh `AWAITING_PAYMENT` cũ. FE đã lưu cache tạm trên thiết bị để tiếp tục thanh toán sau khi thoát/mở lại app trên cùng máy; nhờ BE1 bổ sung `payment` vào `GET /print-jobs/{id}` để hỗ trợ đầy đủ cả khi đổi máy hoặc xóa cache.
2. **BE2 (`POST /support-tickets`)**: Schema `TaoPhieuHoTroReq` hiện tại mới lưu `jobId` và `paymentId` (UUID), chưa có trường lưu `jobCode`, `paymentRef`, `category` (loại sự cố) và `description` (mô tả). FE đang gửi kèm các trường này (và không gửi nội dung file in) để khớp ngay khi BE2 bổ sung.
