using SmartLib.Api.Models;

namespace SmartLib.Api.Data;

// Dữ liệu demo trong bộ nhớ. Thay bằng DbContext/SQL Server khi nhóm tích hợp database.
public static class SmartLibStore
{
    public static List<Book> Books { get; } =
    [
        new()
        {
            Id = "B1",
            Title = "Cấu trúc dữ liệu và giải thuật",
            Author = "Đỗ Xuân Lôi",
            Category = "Tin học",
            Isbn = "978604",
            Publisher = "Đại học Quốc gia",
            PublishedYear = 2022,
            Description = "Tài liệu nhập môn về cấu trúc dữ liệu và các giải thuật cơ bản.",
            Available = 4,
            Total = 6
        },
        new()
        {
            Id = "B2",
            Title = "Clean Code (bản dịch)",
            Author = "Robert C. Martin",
            Category = "Tin học",
            Isbn = "978604",
            Publisher = "NXB Lao động",
            PublishedYear = 2020,
            Description = "Các nguyên tắc viết mã nguồn sạch, dễ đọc và dễ bảo trì.",
            Available = 1,
            Total = 3
        },
        new()
        {
            Id = "B3",
            Title = "Nhập môn giải thuật",
            Author = "Cormen",
            Category = "Tin học",
            PublishedYear = 2019,
            Description = "Giới thiệu các thuật toán và phương pháp phân tích độ phức tạp.",
            Available = 0,
            Total = 3
        }
    };
}
