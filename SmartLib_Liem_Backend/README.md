# Smart-Lib – Backend phần Đọc và tra cứu sách (Phạm Thanh Liêm)

Backend ASP.NET Core Minimal API, .NET 8, dành cho chức năng đọc và tra cứu sách.

## Chức năng

- Lấy danh sách sách.
- Tìm kiếm theo tên sách, tác giả, thể loại, ISBN, nhà xuất bản.
- Lọc theo thể loại.
- Lọc sách còn bản có thể mượn.
- Xem chi tiết sách theo mã.
- Lấy danh sách thể loại để đổ vào bộ lọc.
- Swagger để kiểm thử API.

## Chạy bằng Visual Studio

1. Mở `SmartLib.Api.csproj` bằng Visual Studio 2022.
2. Đảm bảo đã cài workload **ASP.NET and web development** và .NET 8 SDK.
3. Nhấn `F5` hoặc `Ctrl + F5`.
4. Mở `/swagger` trên địa chỉ localhost được Visual Studio hiển thị.

## Chạy bằng terminal

```bash
dotnet restore
dotnet run
```

## API

| Method | Endpoint | Mô tả |
|---|---|---|
| GET | `/api/books` | Danh sách sách |
| GET | `/api/books?q=clean` | Tìm theo từ khóa |
| GET | `/api/books?category=Tin%20học` | Lọc thể loại |
| GET | `/api/books?availableOnly=true` | Chỉ sách còn bản |
| GET | `/api/books/{id}` | Chi tiết sách |
| GET | `/api/books/categories` | Danh sách thể loại |

Có thể kết hợp tham số, ví dụ:
`/api/books?q=code&category=Tin%20học&availableOnly=true`

## Ví dụ phản hồi

```json
{
  "total": 1,
  "items": [
    {
      "id": "B2",
      "title": "Clean Code (bản dịch)",
      "author": "Robert C. Martin",
      "category": "Tin học",
      "available": 1,
      "total": 3
    }
  ]
}
```

## Lưu ý tích hợp

- Dữ liệu hiện nằm trong `Data/SmartLibStore.cs` để chạy demo; khởi động lại ứng dụng sẽ khôi phục dữ liệu mẫu.
- Đây chưa phải kết nối database. Khi nhóm có schema/database chính thức, thay `SmartLibStore` bằng repository/EF Core tương ứng.
- Các API `/api/loans`, `/api/print` không nằm trong phạm vi phần Đọc và tra cứu sách của Liêm.
- Nếu dự án nhóm đã có một ASP.NET Core API chung, hãy chép `Models/Book.cs`, `Data/SmartLibStore.cs`, `Endpoints/BookEndpoints.cs` vào project chung, sau đó gọi `app.MapBookEndpoints()` trong `Program.cs`; tránh tạo API thứ hai nếu nhóm đã có backend.
