import api from "../../src/shared/api/client";
import { env } from "../../src/shared/config/env";
import {
  MOCK_FINE_SUMMARY,
  MOCK_LOANS,
  MOCK_RESERVATIONS,
  MOCK_TITLES,
} from "../mocks/library.mock";
import { BookTitle, FineSummary, LoanItem, ReservationItem } from "../types/library";

const delay = (ms = 250) => new Promise((res) => setTimeout(res, ms));
let mockLoansStore = [...MOCK_LOANS];
let mockReservationsStore = [...MOCK_RESERVATIONS];

const idemKeyCache = new Map<string, string>();
function getOrCreateIdemKey(intentKey: string): string {
  const existing = idemKeyCache.get(intentKey);
  if (existing) return existing;
  const created = `${intentKey}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  idemKeyCache.set(intentKey, created);
  return created;
}
function clearIdemKey(intentKey: string) {
  idemKeyCache.delete(intentKey);
}

export interface SearchFilterParams {
  query: string;
  onlyCs1: boolean;
  onlyAvailable: boolean;
  onlyPrinted: boolean;
}

export const libraryService = {
  async searchTitles(filters: SearchFilterParams): Promise<BookTitle[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      const q = filters.query.trim().toLowerCase();
      return MOCK_TITLES.filter((book) => {
        const matchText =
          !q ||
          book.title.toLowerCase().includes(q) ||
          book.author.toLowerCase().includes(q) ||
          book.isbn.toLowerCase().includes(q) ||
          book.subject.toLowerCase().includes(q);
        const cs1Stock = book.stocks.find((s) => s.campusCode === "CS1");
        const matchCs1 = !filters.onlyCs1 || (cs1Stock && cs1Stock.total > 0);
        const matchAvail =
          !filters.onlyAvailable || book.stocks.some((s) => s.available > 0);
        const matchPrinted = !filters.onlyPrinted || book.bookType === "Sách in";
        return matchText && matchCs1 && matchAvail && matchPrinted;
      });
    }
    const { data } = await api.get("/titles", {
      params: { q: filters.query || undefined },
    });
    return data.items ?? data ?? new Array<BookTitle>();
  },

  async getMyLoans(): Promise<LoanItem[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      return [...mockLoansStore];
    }
    const { data } = await api.get("/me/loans");
    return data.items ?? data ?? new Array<LoanItem>();
  },

  async getFineSummary(): Promise<FineSummary> {
    if (env.dataMode === "mock") {
      await delay(150);
      return MOCK_FINE_SUMMARY;
    }
    const { data } = await api.get("/me/fines");
    return data;
  },

  async borrowByBarcode(barcode: string): Promise<LoanItem> {
    const cleanCode = barcode.trim();
    const intent = `borrow:${cleanCode}`;
    const idemKey = getOrCreateIdemKey(intent);

    if (env.dataMode === "mock") {
      await delay(250);
      const code = cleanCode || "UTH-LIB-009911";
      const newLoan: LoanItem = {
        id: `loan-${Date.now()}`,
        titleId: "title-001",
        barcode: code,
        bookTitle: `Sách mượn mới (${code})`,
        coverAuthorTop: "SÁCH MỚI",
        coverTitle: `Bản sách\n${code}`,
        coverTheme: "dark_teal",
        campusName: "Cơ sở 1",
        borrowedAt: "28/12/2026",
        dueDate: "11/01/2027",
        daysLeft: 14,
        renewCount: 0,
        maxRenewals: 2,
        status: "ACTIVE",
      };
      mockLoansStore = [newLoan, ...mockLoansStore];
      clearIdemKey(intent);
      return newLoan;
    }

    const { data } = await api.post(
      "/loans",
      { barcode: cleanCode },
      { headers: { "Idempotency-Key": idemKey } }
    );
    clearIdemKey(intent);
    return data;
  },

  async returnLoan(loanId: string, barcode: string): Promise<void> {
    const cleanCode = barcode.trim();
    const intent = `return:${loanId}:${cleanCode}`;
    const idemKey = getOrCreateIdemKey(intent);

    if (env.dataMode === "mock") {
      await delay(250);
      mockLoansStore = mockLoansStore.filter((l) => l.id !== loanId);
      clearIdemKey(intent);
      return;
    }

    await api.post(
      "/returns",
      { barcode: cleanCode },
      { headers: { "Idempotency-Key": idemKey } }
    );
    clearIdemKey(intent);
  },

  async renewLoan(loanId: string): Promise<void> {
    const intent = `renew:${loanId}`;
    const idemKey = getOrCreateIdemKey(intent);

    if (env.dataMode === "mock") {
      await delay(250);
      mockLoansStore = mockLoansStore.map((l) =>
        l.id === loanId
          ? {
              ...l,
              renewCount: l.renewCount + 1,
              daysLeft: l.daysLeft + 15,
              dueDate: "22/01/2027",
              status: "ACTIVE",
            }
          : l
      );
      clearIdemKey(intent);
      return;
    }

    await api.post(
      `/loans/${loanId}/renew`,
      {},
      { headers: { "Idempotency-Key": idemKey } }
    );
    clearIdemKey(intent);
  },

  async getMyReservations(): Promise<ReservationItem[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      return [...mockReservationsStore];
    }
    const { data } = await api.get("/me/reservations");
    return data.items ?? data ?? new Array<ReservationItem>();
  },

  async createReservation(book: BookTitle, campusCode = "CS1"): Promise<ReservationItem> {
    if (env.dataMode === "mock") {
      await delay(250);
      if (mockReservationsStore.some((r) => r.titleId === book.id)) {
        throw new Error(`Bạn đã đặt trước sách này tại ${campusCode} rồi.`);
      }
      const item: ReservationItem = {
        id: `res-${Date.now()}`,
        titleId: book.id,
        bookTitle: book.title,
        coverAuthorTop: book.coverAuthorTop,
        coverTitle: book.coverTitle,
        coverTheme: book.coverTheme,
        campusName: campusCode === "CS2" ? "Cơ sở 2" : "Cơ sở 1",
        createdAt: "28/12/2026",
        queuePosition: 1,
        status: "PENDING",
      };
      mockReservationsStore = [item, ...mockReservationsStore];
      return item;
    }

    const { data } = await api.post("/reservations", {
      title_id: book.id,
      campus_code: campusCode,
    });
    return data;
  },

  async cancelReservation(id: string): Promise<void> {
    if (env.dataMode === "mock") {
      await delay(200);
      mockReservationsStore = mockReservationsStore.filter((r) => r.id !== id);
      return;
    }
    await api.delete(`/reservations/${id}`);
  },
};

