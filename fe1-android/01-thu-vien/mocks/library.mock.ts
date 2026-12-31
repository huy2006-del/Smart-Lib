import {
  BookTitle,
  FineItem,
  FineSummary,
  LoanItem,
  ReservationItem,
} from "../types/library";

export const MOCK_TITLES: BookTitle[] = [
  {
    id: "title-001",
    isbn: "978-6040123451",
    title: "Cấu trúc dữ liệu và giải thuật",
    author: "Đỗ Xuân Lôi",
    bookType: "Sách in",
    subject: "Tin học",
    publishYear: 2019,
    edition: "Tái bản lần 2",
    language: "Tiếng Việt",
    loanDurationDays: 30,
    borrowerRoleLabel: "sinh viên",
    coverAuthorTop: "ĐỖ XUÂN LÔI",
    coverTitle: "Cấu trúc\ndữ liệu và\ngiải thuật",
    coverTheme: "light_teal",
    stocks: [
      { campusId: "cs1", campusCode: "CS1", campusName: "Cơ sở 1", shelfLocation: "Kệ A2-05", available: 3, total: 4 },
      { campusId: "cs2", campusCode: "CS2", campusName: "Cơ sở 2", shelfLocation: "Kệ B1-02", available: 1, total: 2 },
      { campusId: "cs3", campusCode: "CS3", campusName: "Cơ sở 3", available: 0, total: 0 },
    ],
  },
  {
    id: "title-002",
    isbn: "978-0262046305",
    title: "Nhập môn giải thuật",
    author: "Thomas H. Cormen và cộng sự",
    bookType: "Sách in",
    subject: "Tin học",
    publishYear: 2022,
    edition: "Tái bản lần 4",
    language: "Tiếng Việt",
    loanDurationDays: 30,
    borrowerRoleLabel: "sinh viên",
    coverAuthorTop: "CORMEN VÀ CỘNG SỰ",
    coverTitle: "Nhập môn\ngiải thuật",
    coverTheme: "dark_teal",
    stocks: [
      {
        campusId: "cs1",
        campusCode: "CS1",
        campusName: "Cơ sở 1",
        shelfLocation: "Kệ B3-12",
        available: 0,
        total: 3,
        earliestReturnDate: "05/01",
      },
      { campusId: "cs2", campusCode: "CS2", campusName: "Cơ sở 2", shelfLocation: "Kệ A1-04", available: 2, total: 3 },
      { campusId: "cs3", campusCode: "CS3", campusName: "Cơ sở 3", available: 0, total: 0 },
    ],
  },
  {
    id: "title-003",
    isbn: "978-6049876501",
    title: "Tối ưu giải thuật định tuyến cho mạng cảm biến",
    author: "Luận văn",
    bookType: "Luận văn",
    subject: "Mạng máy tính",
    publishYear: 2024,
    language: "Tiếng Việt",
    loanDurationDays: 0,
    readOnlyOnSite: true,
    coverAuthorTop: "LUẬN VĂN THẠC SĨ",
    coverTitle: "Tối ưu giải thuật\nđịnh tuyến cho\nmạng cảm biến",
    coverTheme: "light_teal",
    stocks: [
      { campusId: "cs1", campusCode: "CS1", campusName: "Cơ sở 1", shelfLocation: "Phòng đọc LV", available: 1, total: 1 },
    ],
  },
  {
    id: "title-004",
    isbn: "978-6045566778",
    title: "Cơ sở dữ liệu",
    author: "Trần Thị Thanh Hà",
    bookType: "Sách in",
    subject: "Tin học",
    publishYear: 2021,
    language: "Tiếng Việt",
    loanDurationDays: 30,
    borrowerRoleLabel: "sinh viên",
    coverAuthorTop: "TRẦN THỊ THANH HÀ",
    coverTitle: "Cơ sở\ndữ liệu",
    coverTheme: "light_teal",
    stocks: [
      { campusId: "cs2", campusCode: "CS2", campusName: "Cơ sở 2", shelfLocation: "Kệ C1-08", available: 2, total: 3 },
    ],
  },
];

export const MOCK_LOANS: LoanItem[] = [
  {
    id: "loan-101",
    titleId: "title-001",
    barcode: "UTH-LIB-000812",
    bookTitle: "Cấu trúc dữ liệu và giải thuật",
    coverAuthorTop: "ĐỖ XUÂN LÔI",
    coverTitle: "Cấu trúc\ndữ liệu và\ngiải thuật",
    coverTheme: "light_teal",
    campusId: "cs1",
    campusName: "Cơ sở 1",
    borrowedAt: "24/12/2026",
    dueDate: "07/01/2027",
    daysLeft: 12,
    renewDays: 15,
    renewCount: 0,
    maxRenewals: 2,
    status: "ACTIVE",
  },
  {
    id: "loan-102",
    titleId: "title-004",
    barcode: "UTH-LIB-001045",
    bookTitle: "Cơ sở dữ liệu",
    coverAuthorTop: "TRẦN THỊ THANH HÀ",
    coverTitle: "Cơ sở\ndữ liệu",
    coverTheme: "light_teal",
    campusId: "cs2",
    campusName: "Cơ sở 2",
    borrowedAt: "10/12/2026",
    dueDate: "24/12/2026",
    daysLeft: -2,
    renewDays: 15,
    renewCount: 1,
    maxRenewals: 2,
    status: "OVERDUE",
  },
];

export const MOCK_RESERVATIONS: ReservationItem[] = [
  {
    id: "res-201",
    titleId: "title-002",
    bookTitle: "Nhập môn giải thuật",
    coverAuthorTop: "CORMEN VÀ CỘNG SỰ",
    coverTitle: "Nhập môn\ngiải thuật",
    coverTheme: "dark_teal",
    pickupCampusId: "cs1",
    campusName: "Cơ sở 1",
    createdAt: "25/12/2026",
    queuePosition: 2,
    status: "PENDING",
  },
  {
    id: "res-202",
    titleId: "title-oop",
    bookTitle: "Lập trình hướng đối tượng",
    coverAuthorTop: "PHẠM QUANG HUY",
    coverTitle: "Lập trình\nhướng\nđối tượng",
    coverTheme: "light_teal",
    pickupCampusId: "cs2",
    campusName: "Cơ sở 2",
    createdAt: "24/12/2026",
    pickupDeadline: "28/12/2026",
    status: "READY",
  },
];

export const MOCK_HISTORY: Array<{
  id: string;
  titleId: string;
  bookTitle: string;
  coverAuthorTop: string;
  coverTitle: string;
  coverTheme: "light_teal" | "dark_teal";
  campusName: string;
  borrowedAt: string;
  returnedAt: string;
}> = [
  {
    id: "hist-01",
    titleId: "title-001",
    bookTitle: "Cấu trúc dữ liệu và giải thuật",
    coverAuthorTop: "ĐỖ XUÂN LÔI",
    coverTitle: "Cấu trúc\ndữ liệu và\ngiải thuật",
    coverTheme: "light_teal",
    campusName: "Cơ sở 1",
    borrowedAt: "01/12/2026",
    returnedAt: "15/12/2026",
  },
  {
    id: "hist-02",
    titleId: "title-oop",
    bookTitle: "Lập trình hướng đối tượng",
    coverAuthorTop: "PHẠM QUANG HUY",
    coverTitle: "Lập trình\nhướng\nđối tượng",
    coverTheme: "light_teal",
    campusName: "Cơ sở 2",
    borrowedAt: "15/11/2026",
    returnedAt: "29/11/2026",
  },
  {
    id: "hist-03",
    titleId: "title-004",
    bookTitle: "Cơ sở dữ liệu",
    coverAuthorTop: "TRẦN THỊ THANH HÀ",
    coverTitle: "Cơ sở\ndữ liệu",
    coverTheme: "light_teal",
    campusName: "Cơ sở 1",
    borrowedAt: "02/11/2026",
    returnedAt: "16/11/2026",
  },
];

export const MOCK_FINE_SUMMARY: FineSummary = {
  totalUnpaid: 0,
  isBorrowBlocked: false,
  items: new Array<FineItem>(),
};
