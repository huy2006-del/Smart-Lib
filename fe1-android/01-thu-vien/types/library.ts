export interface CampusStock {
  campusId: string;
  campusCode: string;
  campusName: string;
  shelfLocation?: string;
  available: number;
  total: number;
  earliestReturnDate?: string;
}

export interface BookTitle {
  id: string;
  isbn: string;
  title: string;
  author: string;
  bookType: "Sách in" | "Luận văn" | "Tài liệu tham khảo";
  subject: string;
  publishYear: number;
  edition?: string;
  language: string;
  loanDurationDays: number;
  readOnlyOnSite?: boolean;
  coverAuthorTop: string;
  coverTitle: string;
  coverTheme: "light_teal" | "dark_teal";
  isFavorite?: boolean;
  stocks: CampusStock[];
}

export interface LoanItem {
  id: string;
  titleId: string;
  barcode: string;
  bookTitle: string;
  coverAuthorTop: string;
  coverTitle: string;
  coverTheme: "light_teal" | "dark_teal";
  campusName: string;
  borrowedAt: string;
  dueDate: string;
  daysLeft: number;
  renewCount: number;
  maxRenewals: number;
  status: "ACTIVE" | "OVERDUE";
}

export interface ReservationItem {
  id: string;
  titleId: string;
  bookTitle: string;
  coverAuthorTop: string;
  coverTitle: string;
  coverTheme: "light_teal" | "dark_teal";
  campusName: string;
  createdAt: string;
  queuePosition?: number;
  pickupDeadline?: string;
  status: "PENDING" | "READY" | "MANAGED_BY_ILS";
}

export interface LoanHistoryItem {
  id: string;
  titleId: string;
  bookTitle: string;
  coverAuthorTop: string;
  coverTitle: string;
  coverTheme: "light_teal" | "dark_teal";
  campusName: string;
  borrowedAt: string;
  returnedAt: string;
}

export interface FineSummary {
  totalUnpaid: number;
  isBorrowBlocked: boolean;
  blockReason?: string;
}
