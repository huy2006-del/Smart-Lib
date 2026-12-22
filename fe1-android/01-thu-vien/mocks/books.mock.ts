import type { BookPage } from "../types/book";

export const mockBooks: BookPage = {
    items: [
        {
            id: "00000000-0000-4000-8000-000000000001",
            isbn: null,
            name: "Cấu trúc dữ liệu và giải thuật",
            authors: "Đỗ Xuân Lôi",
            publisher: "NXB Giáo dục",
            pub_year: null,
            subject: "Công nghệ thông tin",
            material_type: "BOOK",
            total_copies: 10,
            available_copies: 5,
        },
    ],
    total: 1,
    page: 1,
    size: 20,
};