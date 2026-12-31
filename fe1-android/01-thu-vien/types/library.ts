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
  bookType: string;
  subject: string;
  publishYear: number;
  edition?: string;
  language: string;
  loanDurationDays?: number;
  borrowerRoleLabel?: string;
  readOnlyOnSite?: boolean;
  coverAuthorTop: string;
  coverTitle: string;
  coverTheme: "light_teal" | "dark_teal";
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
  campusId?: string;
  campusName: string;
  borrowedAt: string;
  returnedAt?: string;
  dueDate: string;
  daysLeft: number;
  renewDays?: number;
  renewCount: number;
  maxRenewals: number;
  status: "ACTIVE" | "OVERDUE" | "RETURNED";
}

export interface ReservationItem {
  id: string;
  titleId: string;
  bookTitle: string;
  coverAuthorTop: string;
  coverTitle: string;
  coverTheme: "light_teal" | "dark_teal";
  pickupCampusId: string;
  campusName: string;
  createdAt: string;
  queuePosition?: number;
  pickupDeadline?: string;
  status: "PENDING" | "READY" | "MANAGED_BY_ILS" | "CANCELLED";
}

export interface FineItem {
  id: string;
  loanId?: string;
  bookTitle: string;
  reason: string;
  amount: number;
  status: "UNPAID" | "PAID";
  createdAt: string;
}

export interface FineSummary {
  totalUnpaid: number;
  isBorrowBlocked: boolean;
  blockReason?: string;
  items: FineItem[];
}
