import api from "../../src/shared/api/client";
import { env } from "../../src/shared/config/env";
import {
  MOCK_CAMPUSES,
  MOCK_FINES,
  MOCK_LOANS,
  MOCK_RESERVATIONS,
  MOCK_TITLES,
} from "../mocks/library.mock";
import { BookTitle, Campus, FineItem, LoanItem, ReservationItem } from "../types/library";

const delay = (ms = 300) => new Promise((res) => setTimeout(res, ms));
let mockLoansStore = [...MOCK_LOANS];
let mockReservationsStore = [...MOCK_RESERVATIONS];
const makeKey = (p: string) => `${p}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

export const libraryService = {
  async getCampuses(): Promise<Campus[]> {
    if (env.dataMode === "mock") {
      await delay(150);
      return MOCK_CAMPUSES;
    }
    const { data } = await api.get("/campuses");
    return data;
  },

  async searchTitles(query: string, campusId: string): Promise<BookTitle[]> {
    if (env.dataMode === "mock") {
      await delay(250);
      const q = query.trim().toLowerCase();
      return MOCK_TITLES.filter(
        (i) =>
          (campusId === "all" || i.campusId === campusId) &&
          (!q ||
            i.title.toLowerCase().includes(q) ||
            i.author.toLowerCase().includes(q) ||
            i.isbn.toLowerCase().includes(q))
      );
    }
    const { data } = await api.get("/titles", {
      params: { q: query || undefined, campus_id: campusId !== "all" ? campusId : undefined },
    });
    return data.items ?? [];
  },

  async getMyLoans(): Promise<LoanItem[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      return [...mockLoansStore];
    }
    const { data } = await api.get("/me/loans");
    return data.items ?? [];
  },

  async borrowByBarcode(barcode: string, idemKey?: string): Promise<LoanItem> {
    const key = idemKey ?? makeKey("borrow");
    if (env.dataMode === "mock") {
      await delay(300);
      const code = barcode.trim() || "UTH-LIB-009911";
      const item: LoanItem = {
        id: `loan-${Date.now()}`,
        titleId: "title-001",
        barcode: code,
        bookTitle: `Sách quét mã (${code})`,
        author: "Tác giả UTH",
        campusName: "Cơ sở 1 - Bình Thạnh",
        borrowedAt: "24/12/2026",
        dueDate: "07/01/2027",
        daysLeft: 14,
        renewCount: 0,
        maxRenewals: 2,
        status: "ACTIVE",
      };
      mockLoansStore = [item, ...mockLoansStore];
      return item;
    }
    const { data } = await api.post("/loans", { barcode }, { headers: { "Idempotency-Key": key } });
    return data;
  },

  async returnLoan(loanId: string, barcode: string, idemKey?: string): Promise<void> {
    const key = idemKey ?? makeKey("return");
    if (env.dataMode === "mock") {
      await delay(250);
      mockLoansStore = mockLoansStore.filter((l) => l.id !== loanId);
      return;
    }
    await api.post("/returns", { barcode }, { headers: { "Idempotency-Key": key } });
  },

  async renewLoan(loanId: string, idemKey?: string): Promise<void> {
    const key = idemKey ?? makeKey("renew");
    if (env.dataMode === "mock") {
      await delay(250);
      mockLoansStore = mockLoansStore.map((l) =>
        l.id === loanId
          ? { ...l, renewCount: l.renewCount + 1, dueDate: "12/01/2027", daysLeft: l.daysLeft + 14, status: "ACTIVE" }
          : l
      );
      return;
    }
    await api.post(`/loans/${loanId}/renew`, {}, { headers: { "Idempotency-Key": key } });
  },

  async getMyReservations(): Promise<ReservationItem[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      return [...mockReservationsStore];
    }
    const { data } = await api.get("/me/reservations");
    return data.items ?? [];
  },

  async createReservation(book: BookTitle): Promise<ReservationItem> {
    if (env.dataMode === "mock") {
      await delay(300);
      if (mockReservationsStore.some((r) => r.titleId === book.id && r.status !== "CANCELLED")) {
        throw new Error("Bạn đã đặt trước đầu sách này rồi.");
      }
      const created: ReservationItem = {
        id: `res-${Date.now()}`,
        titleId: book.id,
        bookTitle: book.title,
        author: book.author,
        campusName: book.campusName,
        createdAt: "24/12/2026",
        status: "PENDING",
      };
      mockReservationsStore = [created, ...mockReservationsStore];
      return created;
    }
    const { data } = await api.post("/reservations", { title_id: book.id, campus_id: book.campusId });
    return data;
  },

  async cancelReservation(id: string): Promise<void> {
    if (env.dataMode === "mock") {
      await delay(250);
      mockReservationsStore = mockReservationsStore.filter((r) => r.id !== id);
      return;
    }
    await api.delete(`/reservations/${id}`);
  },

  async getMyFines(): Promise<FineItem[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      return MOCK_FINES;
    }
    const { data } = await api.get("/me/fines");
    return data.items ?? [];
  },
};
