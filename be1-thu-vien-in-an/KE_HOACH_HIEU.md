# Kế hoạch thực hiện BE 1: File in và báo giá

**Người phụ trách:** Hiếu (Người 3)
**Phạm vi:** `be1-thu-vien-in-an/`, chủ yếu `app/in_an/domain/tep_in.py`, `xu_ly_tep.py`, `app/chung/luu_tru.py`, `Dockerfile`
**Thời gian dự kiến:** 23/12/2026 – 30/12/2026

## 1. Phân tích yêu cầu

**Mục tiêu:** bạn đọc tải được Word, PDF, ảnh và file Google; file lỗi hoặc có virus bị chặn rõ ràng; file không bị kẹt.

**Luồng xử lý:** xin URL tải lên → tải file lên kho → báo tải xong → kiểm loại file → quét virus → chuyển PDF → đếm trang → xem trước → báo giá → gửi lệnh (phần lệnh do Người 4 phụ trách).

## 2. Bảng kế hoạch

| # | Mức | Việc | Hiện trạng trong code | Cách làm | Hạn | Trạng thái |
|---|---|---|---|---|---|---|
| 1 | Gấp | Kiểm đồng ý khi tải file, báo giá | Đã có `app/core/dong_y.py` nhưng route in chưa dùng | Gắn `yeu_cau_dong_y` vào route | 23/12 | Chưa làm |
| 2 | Quan trọng | Cài LibreOffice | Dockerfile chưa cài | Cài Writer và font, đặt `SOFFICE_BIN` | 24/12 | Chưa làm |
| 3 | Quan trọng | ClamAV và S3 ở production | Không cấu hình thì bỏ qua quét; vẫn lưu trong RAM | Production: không quét được thì từ chối, bắt buộc S3 | 24/12 | Chưa làm |
| 4 | Quan trọng | Kiểm sâu DOCX | Chỉ kiểm chữ ký ZIP | Kiểm thành phần bên trong và cỡ giải nén | 25/12 | Chưa làm |
| 5 | Quan trọng | File không bị kẹt | Lỗi lạ để file ở `PROCESSING`; có thể xử lý trùng | Chuyển `REJECTED`, khóa theo file | 25/12 | Chưa làm |
| 6 | Quan trọng + Nên làm | Xóa file đúng cách (JOB-07), trả lý do từ chối | Xóa lỗi vẫn đánh dấu đã xóa; mất lý do | Chỉ đánh dấu khi xóa được; chủ file vẫn đọc được lý do | 26/12 | Chưa làm |
| 7 | Nên làm | Header upload, `QUOTE_STALE` | Thiếu header mã hóa; bật sự cố sau báo giá không bị phát hiện | Trả đúng header; kiểm lại khi gửi lệnh | 26/12 | Chưa làm |
| 8 | Quan trọng | Gộp ảnh, xoay theo EXIF | Mỗi lần một ảnh, không xoay | API `POST /print-files/merge-images` | 28/12 | Chưa làm |
| 9 | Quan trọng | Google Drive | Chưa tích hợp | API `POST /print-files/google-drive` xuất sang PDF | 29/12 | Chưa làm |
| 10 | — | Kiểm thử chung, tạo PR, sửa theo nhận xét | — | Chạy Ruff, pytest, thử bằng Docker | 30/12 | Chưa làm |

## 3. Tiêu chí hoàn thành

| # | Đạt khi |
|---|---|
| 1 | Người đã rút đồng ý nhận `403 CONSENT_REQUIRED` |
| 2 | File Word 20 trang chuyển PDF dưới 30 giây trong Docker |
| 3 | Production không có ClamAV thì file bị từ chối `SCAN_UNAVAILABLE`; không có S3 thì không khởi động |
| 4 | DOCX hỏng bị từ chối `FILE_CORRUPTED` |
| 5 | Không còn file nằm mãi ở `PROCESSING` |
| 6 | Xóa thất bại được thử lại; xem được `reject_reason` |
| 7 | Tải lên S3 không bị 403; báo giá cũ nhận `409 QUOTE_STALE` |
| 8 | Gộp 3 ảnh ra PDF 3 trang, đúng hướng |
| 9 | Google Docs, Slides, Sheets thành file `READY` (Drive giới hạn xuất 10 MB) |
| 10 | CI xanh, nhóm trưởng duyệt PR |

## 4. Cần phối hợp

| Với ai | Nội dung |
|---|---|
| Người 1 (Hoàng) | Việc 8, 9 thêm dòng vào `app/core/openapi.py`, `phan_hoi.py`. Thông báo `CONSENT_REQUIRED` đang ghi “trước khi mượn sách”, chưa hợp với in |
| Người 4 (Thoại) | Việc 7 thêm 2 dòng vào `app/in_an/domain/lenh_in.py`; việc 1, 8, 9 sửa `app/in_an/api/routes.py` |
| Người 5 (Gia Huy) | Thêm `tests/e2e/test_tep_in.py`, sửa 1 test trong `tests/unit/test_in_an.py` |
| Nhóm trưởng | Thêm dịch vụ ClamAV và kho S3 vào `compose.yml` (nằm ngoài thư mục BE1) |
| Các bạn FE | Gửi đúng `upload_headers`; thống nhất 2 API mới và quyền Drive `drive.file` |

## 5. Quy trình Git

| Pull Request | Nhánh | Việc |
|---|---|---|
| 1 | `feat/be1-file-consent` | Kế hoạch này, việc 1 |
| 2 | `fix/be1-file-safety` | Việc 2–7 |
| 3 | `feat/be1-file-sources` | Việc 8–9 |

Mỗi việc một commit tiếng Anh. Không push thẳng vào `main`, không tự merge; tạo PR xong thì nhắn nhóm trưởng.
