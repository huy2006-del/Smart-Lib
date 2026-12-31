
import api from "../../src/shared/api/client";
import { env } from "../../src/shared/config/env";
import {
  MOCK_HISTORY,
  MOCK_LOANS,
  MOCK_RESERVATIONS,
  MOCK_TITLES,
} from "../mocks/library.mock";
import type {
  BookTitle,
  FineItem,
  FineSummary,
  LoanItem,
  ReservationItem,
} from "../types/library";

const delay = (ms = 220): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// ==================== MOCK DATA ====================

let mockLoansStore: LoanItem[] = [...MOCK_LOANS];

let mockHistoryStore: LoanItem[] = MOCK_HISTORY.map((h) => ({
  id: h.id,
  titleId: h.titleId,
  barcode: `UTH-HIST-${h.id}`,
  bookTitle: h.bookTitle,
  coverAuthorTop: h.coverAuthorTop,
  coverTitle: h.coverTitle,
  coverTheme: h.coverTheme,
  campusName: h.campusName,
  borrowedAt: h.borrowedAt,
  returnedAt: h.returnedAt,
  dueDate: h.returnedAt,
  daysLeft: 0,
  renewCount: 0,
  maxRenewals: 2,
  status: "RETURNED",
}));

let mockReservationsStore: ReservationItem[] =
  MOCK_RESERVATIONS.map((reservation) => ({
    ...reservation,
    pickupCampusId: reservation.campusName.includes("2")
      ? "cs2"
      : "cs1",
  }));

// ==================== FAVORITES ====================

const favoritesByAccount = new Map<string, Set<string>>();

function getAccountFavoriteSet(userId: string): Set<string> {
  const key = userId || "guest";

  let favoriteSet = favoritesByAccount.get(key);

  if (!favoriteSet) {
    favoriteSet = new Set(
      env.dataMode === "mock"
        ? ["title-001", "title-002", "title-004"]
        : []
    );

    favoritesByAccount.set(key, favoriteSet);
  }

  return favoriteSet;
}

// ==================== IDEMPOTENCY KEY ====================

const idemKeyCache = new Map<string, string>();

function getOrCreateIdemKey(intent: string): string {
  const existingKey = idemKeyCache.get(intent);

  if (existingKey) {
    return existingKey;
  }

  const createdKey = `${intent}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;

  idemKeyCache.set(intent, createdKey);

  return createdKey;
}

function clearIdemKey(intent: string): void {
  idemKeyCache.delete(intent);
}

// ==================== ERROR HANDLING ====================

export function parseBackendLibraryError(err: unknown): Error {
  const error = err as {
    code?: string;
    message?: string;
    response?: {
      data?: {
        code?: string;
        message?: string;
      };
    };
  };

  const code = error?.response?.data?.code ?? error?.code;
  const message =
    error?.response?.data?.message ?? error?.message;

  switch (code) {
    case "WIFI_NOT_ALLOWED":
    case "INVALID_CAMPUS_NETWORK":
      return new Error(
        "Thiết bị chưa kết nối Wi-Fi nội bộ thư viện UTH. Vui lòng kiểm tra mạng."
      );

    case "QUOTA_EXCEEDED":
      return new Error(
        "Bạn đã mượn đạt giới hạn tối đa theo quy định của nhóm tài khoản."
      );

    case "BORROW_BLOCKED_UNPAID_FINE":
      return new Error(
        "Tài khoản đang bị khóa mượn mới do có khoản phí phạt chưa thanh toán."
      );

    case "CONSENT_WITHDRAWN":
      return new Error(
        "Bạn đã rút đồng ý xử lý dữ liệu nên không thể mượn/đặt trước mới."
      );

    case "MANAGED_BY_ILS":
      return new Error(
        "Đầu sách do hệ thống thư viện ngoài (ILS) quản lý trực tiếp. Vui lòng liên hệ quầy."
      );

    case "INVALID_BARCODE":
    case "COPY_NOT_FOUND":
      return new Error(
        "Mã vạch bản sách không hợp lệ hoặc bản sách chưa sẵn sàng."
      );

    case "MAX_RENEWALS_REACHED":
      return new Error(
        "Sách đã hết lượt gia hạn hoặc đang quá hạn trả."
      );

    default:
      return new Error(
        message || "Không thể xử lý yêu cầu thư viện. Vui lòng thử lại."
      );
  }
}

// ==================== DATA MAPPING ====================

function mapApiBookTitle(raw: any): BookTitle {
  if (Array.isArray(raw?.stocks) && raw?.coverTitle) {
    return raw as BookTitle;
  }

  const rawStocks = raw?.campuses ?? raw?.stocks ?? [];

  const stocks = rawStocks.map((campus: any) => ({
    campusId: String(
      campus.campus_id ??
        campus.campusId ??
        campus.id ??
        ""
    ),
    campusCode: String(
      campus.campus_code ??
        campus.campusCode ??
        campus.code ??
        "CS1"
    ),
    campusName: String(
      campus.campus_name ??
        campus.campusName ??
        campus.name ??
        "Cơ sở 1"
    ),
    shelfLocation:
      campus.shelf_location ??
      campus.shelfLocation ??
      campus.shelf_code,
    available: Number(
      campus.available_copies ??
        campus.available ??
        0
    ),
    total: Number(
      campus.total_copies ??
        campus.total ??
        0
    ),
    earliestReturnDate:
      campus.earliest_return_date ??
      campus.earliestReturnDate,
  }));

  const titleStr = String(
    raw?.title ?? "Tài liệu thư viện"
  );

  const authorStr = String(
    raw?.author ?? "Chưa cập nhật"
  );

  return {
    id: String(raw?.id ?? ""),
    isbn: String(raw?.isbn ?? "—"),
    title: titleStr,
    author: authorStr,
    bookType: String(
      raw?.book_type ??
        raw?.bookType ??
        "Sách in"
    ),
    subject: String(
      raw?.subject ??
        raw?.category ??
        "Tổng hợp"
    ),
    publishYear: Number(
      raw?.publish_year ??
        raw?.publishYear ??
        2024
    ),
    edition: raw?.edition,
    language: String(
      raw?.language ?? "Tiếng Việt"
    ),
    loanDurationDays:
      raw?.loan_duration_days !== undefined
        ? Number(raw.loan_duration_days)
        : raw?.loanDurationDays,
    borrowerRoleLabel:
      raw?.borrower_role_label ??
      raw?.borrowerRoleLabel,
    readOnlyOnSite: Boolean(
      raw?.read_only_on_site ??
        raw?.readOnlyOnSite ??
        false
    ),
    coverAuthorTop: authorStr.toUpperCase(),
    coverTitle: titleStr,
    coverTheme: raw?.coverTheme ?? "light_teal",
    stocks,
  };
}

function mapApiLoan(raw: any): LoanItem {
  if (raw?.bookTitle && raw?.coverTitle) {
    return raw as LoanItem;
  }

  const titleStr = String(
    raw?.title ??
      raw?.book_title ??
      raw?.bookTitle ??
      "Sách mượn"
  );

  const statusRaw = String(
    raw?.status ?? "ACTIVE"
  ).toUpperCase();

  const isReturned =
    statusRaw === "RETURNED" ||
    Boolean(raw?.returned_at ?? raw?.returnedAt);

  const isOverdue =
    !isReturned &&
    (
      statusRaw === "OVERDUE" ||
      Number(raw?.days_left ?? 0) < 0
    );

  return {
    id: String(raw?.id ?? ""),
    titleId: String(
      raw?.title_id ??
        raw?.titleId ??
        ""
    ),
    barcode: String(
      raw?.barcode ??
        raw?.copy_barcode ??
        ""
    ),
    bookTitle: titleStr,
    coverAuthorTop: String(
      raw?.author ?? "THƯ VIỆN UTH"
    ).toUpperCase(),
    coverTitle: titleStr,
    coverTheme: "light_teal",
    campusId: raw?.campus_id ?? raw?.campusId,
    campusName: String(
      raw?.campus_name ??
        raw?.campusName ??
        "Cơ sở 1"
    ),
    borrowedAt: String(
      raw?.borrowed_at ??
        raw?.borrowedAt ??
        ""
    ),
    returnedAt:
      raw?.returned_at ??
      raw?.returnedAt,
    dueDate: String(
      raw?.due_date ??
        raw?.dueDate ??
        ""
    ),
    daysLeft: Number(
      raw?.days_left ??
        raw?.daysLeft ??
        0
    ),
    renewDays:
      raw?.renew_days ??
      raw?.renewDays,
    renewCount: Number(
      raw?.renew_count ??
        raw?.renewCount ??
        0
    ),
    maxRenewals: Number(
      raw?.max_renewals ??
        raw?.maxRenewals ??
        1
    ),
    status: isReturned
      ? "RETURNED"
      : isOverdue
        ? "OVERDUE"
        : "ACTIVE",
  };
}

function mapApiReservation(raw: any): ReservationItem {
  if (raw?.bookTitle && raw?.pickupCampusId) {
    return raw as ReservationItem;
  }

  const titleStr = String(
    raw?.title ??
      raw?.book_title ??
      raw?.bookTitle ??
      "Sách đặt trước"
  );

  return {
    id: String(raw?.id ?? ""),
    titleId: String(
      raw?.title_id ??
        raw?.titleId ??
        ""
    ),
    bookTitle: titleStr,
    coverAuthorTop: String(
      raw?.author ?? "ĐẶT TRƯỚC"
    ).toUpperCase(),
    coverTitle: titleStr,
    coverTheme: "dark_teal",
    pickupCampusId: String(
      raw?.pickup_campus_id ??
        raw?.pickupCampusId ??
        ""
    ),
    campusName: String(
      raw?.pickup_campus_name ??
        raw?.campusName ??
        "Cơ sở 1"
    ),
    createdAt: String(
      raw?.created_at ??
        raw?.createdAt ??
        ""
    ),
    queuePosition:
      raw?.queue_position ??
      raw?.queuePosition,
    pickupDeadline:
      raw?.pickup_deadline ??
      raw?.pickupDeadline ??
      raw?.expires_at,
    status: (
      raw?.status ?? "PENDING"
    ) as ReservationItem["status"],
  };
}

// ==================== FILTER PARAMS ====================

export interface SearchFilterParams {
  query: string;
  campusFilter?: string;
  onlyAvailable?: boolean;
  bookType?: string;
  page?: number;
  pageSize?: number;
}

// ==================== LIBRARY SERVICE ====================

export const libraryService = {
  // UC-04: Tìm kiếm, phân trang và bộ lọc
  async searchTitles(
    filters: SearchFilterParams
  ): Promise<BookTitle[]> {
    if (env.dataMode === "mock") {
      await delay(200);

      const query = filters.query.trim().toLowerCase();

      return MOCK_TITLES.filter((book) => {
        const matchText =
          !query ||
          book.title.toLowerCase().includes(query) ||
          book.author.toLowerCase().includes(query) ||
          book.isbn.toLowerCase().includes(query) ||
          book.subject.toLowerCase().includes(query);

        const matchCampus =
          !filters.campusFilter ||
          book.stocks.some(
            (stock) =>
              stock.campusCode === filters.campusFilter &&
              stock.total > 0
          );

        const matchAvailable =
          !filters.onlyAvailable ||
          book.stocks.some(
            (stock) => stock.available > 0
          );

        const matchType =
          !filters.bookType ||
          book.bookType === filters.bookType;

        return (
          matchText &&
          matchCampus &&
          matchAvailable &&
          matchType
        );
      });
    }

    try {
      const { data } = await api.get("/titles", {
        params: {
          q: filters.query.trim() || undefined,
          campus: filters.campusFilter || undefined,
          available_only:
            filters.onlyAvailable || undefined,
          book_type: filters.bookType || undefined,
          page: filters.page ?? 1,
          page_size: filters.pageSize ?? 20,
        },
      });

      const list = Array.isArray(data)
        ? data
        : data?.items ?? [];

      return list.map(mapApiBookTitle);
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-04: Chi tiết đầu sách theo ID
  async getTitleById(
    titleId: string
  ): Promise<BookTitle | null> {
    if (!titleId) {
      return null;
    }

    if (env.dataMode === "mock") {
      await delay(150);

      return (
        MOCK_TITLES.find(
          (title) => title.id === titleId
        ) ?? null
      );
    }

    try {
      const { data } = await api.get(
        `/titles/${titleId}`
      );

      return mapApiBookTitle(data);
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // Kiểm tra Wi-Fi nội bộ thư viện
  async checkLibraryWifi(): Promise<{
    isLibraryWifi: boolean;
    campusName?: string;
  }> {
    if (env.dataMode === "mock") {
      return {
        isLibraryWifi: true,
        campusName: "Cơ sở 1",
      };
    }

    try {
      const { data } = await api.get(
        "/campuses/current"
      );

      return {
        isLibraryWifi: Boolean(
          data?.is_library_wifi ??
            data?.in_campus ??
            true
        ),
        campusName:
          data?.campus_name ?? data?.name,
      };
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-05 & UC-09: Sách đang mượn
  async getMyLoans(): Promise<LoanItem[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      return [...mockLoansStore];
    }

    try {
      const { data } = await api.get("/me/loans");

      const list = Array.isArray(data)
        ? data
        : data?.items ?? [];

      return list
        .map(mapApiLoan)
        .filter(
          (loan: LoanItem) =>
            loan.status !== "RETURNED"
        );
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // Lịch sử mượn trả
  async getLoanHistory(): Promise<LoanItem[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      return [...mockHistoryStore];
    }

    try {
      const { data } = await api.get(
        "/me/loans",
        {
          params: {
            status: "all",
          },
        }
      );

      const list = Array.isArray(data)
        ? data
        : data?.items ?? [];

      return list
        .map(mapApiLoan)
        .filter(
          (loan: LoanItem) =>
            loan.status === "RETURNED"
        );
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-10: Danh sách và tổng khoản phạt
  async getFineSummary(): Promise<FineSummary> {
    if (env.dataMode === "mock") {
      await delay(150);

      return {
        totalUnpaid: 0,
        isBorrowBlocked: false,
        items: [],
      };
    }

    try {
      const { data } = await api.get("/me/fines");

      const rawItems = Array.isArray(data)
        ? data
        : data?.items ?? [];

      const items: FineItem[] = rawItems.map(
        (fine: any) => ({
          id: String(fine.id ?? ""),
          loanId:
            fine.loan_id ??
            fine.loanId,
          bookTitle: String(
            fine.book_title ??
              fine.bookTitle ??
              "Khoản phạt thư viện"
          ),
          reason: String(
            fine.reason ?? "Trễ hạn trả sách"
          ),
          amount: Number(fine.amount ?? 0),
          status:
            fine.status === "PAID"
              ? "PAID"
              : "UNPAID",
          createdAt: String(
            fine.created_at ??
              fine.createdAt ??
              ""
          ),
        })
      );

      const totalUnpaid = items
        .filter(
          (item) => item.status === "UNPAID"
        )
        .reduce(
          (total, item) => total + item.amount,
          0
        );

      return {
        totalUnpaid,
        isBorrowBlocked: Boolean(
          data?.is_borrow_blocked ?? totalUnpaid > 0
        ),
        blockReason: data?.block_reason,
        items,
      };
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-05: Mượn sách bằng barcode
  async borrowByBarcode(
    barcode: string
  ): Promise<LoanItem> {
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
        borrowedAt: "31/12/2026",
        dueDate: "30/01/2027",
        daysLeft: 30,
        renewCount: 0,
        maxRenewals: 2,
        status: "ACTIVE",
      };

      mockLoansStore = [
        newLoan,
        ...mockLoansStore,
      ];

      clearIdemKey(intent);

      return newLoan;
    }

    try {
      const wifi = await this.checkLibraryWifi();

      if (!wifi.isLibraryWifi) {
        throw parseBackendLibraryError({
          code: "WIFI_NOT_ALLOWED",
        });
      }

      const { data } = await api.post(
        "/loans",
        {
          barcode: cleanCode,
        },
        {
          headers: {
            "Idempotency-Key": idemKey,
          },
        }
      );

      clearIdemKey(intent);

      return mapApiLoan(data);
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-06: Trả sách
  async returnLoan(
    loanId: string,
    barcode: string
  ): Promise<void> {
    const cleanCode = barcode.trim();
    const intent = `return:${loanId}:${cleanCode}`;
    const idemKey = getOrCreateIdemKey(intent);

    if (env.dataMode === "mock") {
      await delay(250);

      const target = mockLoansStore.find(
        (loan) => loan.id === loanId
      );

      mockLoansStore = mockLoansStore.filter(
        (loan) => loan.id !== loanId
      );

      if (target) {
        mockHistoryStore = [
          {
            ...target,
            status: "RETURNED",
            returnedAt: "31/12/2026",
            daysLeft: 0,
          },
          ...mockHistoryStore,
        ];
      }

      clearIdemKey(intent);

      return;
    }

    try {
      await api.post(
        "/returns",
        {
          barcode: cleanCode,
        },
        {
          headers: {
            "Idempotency-Key": idemKey,
          },
        }
      );

      clearIdemKey(intent);
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-07: Gia hạn mượn sách
  async renewLoan(
    loanId: string
  ): Promise<void> {
    const intent = `renew:${loanId}`;
    const idemKey = getOrCreateIdemKey(intent);

    if (env.dataMode === "mock") {
      await delay(250);

      mockLoansStore = mockLoansStore.map(
        (loan) => {
          if (loan.id !== loanId) {
            return loan;
          }

          const extraDays = loan.renewDays ?? 15;

          return {
            ...loan,
            renewCount: loan.renewCount + 1,
            daysLeft: loan.daysLeft + extraDays,
            dueDate: "22/01/2027",
            status: "ACTIVE",
          };
        }
      );

      clearIdemKey(intent);

      return;
    }

    try {
      await api.post(
        `/loans/${loanId}/renew`,
        {},
        {
          headers: {
            "Idempotency-Key": idemKey,
          },
        }
      );

      clearIdemKey(intent);
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-08: Danh sách đặt trước
  async getMyReservations(): Promise<ReservationItem[]> {
    if (env.dataMode === "mock") {
      await delay(200);
      return [...mockReservationsStore];
    }

    try {
      const { data } = await api.get(
        "/me/reservations"
      );

      const list = Array.isArray(data)
        ? data
        : data?.items ?? [];

      return list
        .map(mapApiReservation)
        .filter(
          (reservation: ReservationItem) =>
            reservation.status !== "CANCELLED"
        );
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-08: Đặt trước sách
  async createReservation(
    book: BookTitle,
    pickupCampusId: string
  ): Promise<ReservationItem> {
    const targetStock =
      book.stocks.find(
        (stock) =>
          stock.campusId === pickupCampusId
      ) ?? book.stocks[0];

    const resolvedCampusId =
      targetStock?.campusId ||
      pickupCampusId ||
      "cs1";

    if (env.dataMode === "mock") {
      await delay(250);

      const alreadyReserved = mockReservationsStore.some(
        (reservation) =>
          reservation.titleId === book.id
      );

      if (alreadyReserved) {
        throw new Error(
          `Bạn đã đặt trước đầu sách này tại ${
            targetStock?.campusName ??
            "cơ sở đã chọn"
          } rồi.`
        );
      }

      const item: ReservationItem = {
        id: `res-${Date.now()}`,
        titleId: book.id,
        bookTitle: book.title,
        coverAuthorTop: book.coverAuthorTop,
        coverTitle: book.coverTitle,
        coverTheme: book.coverTheme,
        pickupCampusId: resolvedCampusId,
        campusName:
          targetStock?.campusName ?? "Cơ sở 1",
        createdAt: "31/12/2026",
        queuePosition: 1,
        status: "PENDING",
      };

      mockReservationsStore = [
        item,
        ...mockReservationsStore,
      ];

      return item;
    }

    try {
      const { data } = await api.post(
        "/reservations",
        {
          title_id: book.id,
          pickup_campus_id: resolvedCampusId,
        }
      );

      return mapApiReservation(data);
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // UC-08: Hủy đặt trước
  async cancelReservation(
    id: string
  ): Promise<void> {
    if (env.dataMode === "mock") {
      await delay(200);

      mockReservationsStore =
        mockReservationsStore.filter(
          (reservation) => reservation.id !== id
        );

      return;
    }

    try {
      await api.delete(`/reservations/${id}`);
    } catch (err) {
      throw parseBackendLibraryError(err);
    }
  },

  // ==================== FAVORITE BOOKS ====================

  async getFavoriteBooks(
    userId: string
  ): Promise<BookTitle[]> {
    const favoriteSet = getAccountFavoriteSet(userId);

    if (favoriteSet.size === 0) {
      return [];
    }

    const allTitles = await this.searchTitles({
      query: "",
      pageSize: 100,
    });

    return allTitles.filter(
      (book) => favoriteSet.has(book.id)
    );
  },

  async toggleFavoriteBook(
    userId: string,
    titleId: string
  ): Promise<string[]> {
    const favoriteSet = getAccountFavoriteSet(userId);

    if (favoriteSet.has(titleId)) {
      favoriteSet.delete(titleId);
    } else {
      favoriteSet.add(titleId);
    }

    return Array.from(favoriteSet);
  },
};
