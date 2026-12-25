export interface Campus {
  id: string;
  code: string;
  name: string;
}

export interface BookTitle {
  id: string;
  isbn: string;
  title: string;
  author: string;
  category: string;
  publisher: string;
  publishYear: number;
  description: string;
  campusId: string;
  campusName: string;
  totalCopies: number;
  availableCopies: number;
}

export interface LoanItem {
  id: string;
  titleId: string;
  barcode: string;
  bookTitle: string;
  author: string;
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
  author: string;
  campusName: string;
  createdAt: string;
  expiresAt?: string;
  status: "PENDING" | "READY" | "MANAGED_BY_ILS" | "CANCELLED";
}

export interface FineItem {
  id: string;
  loanId: string;
  bookTitle: string;
  reason: string;
  amount: number;
  status: "UNPAID" | "PAID";
  createdAt: string;
}
