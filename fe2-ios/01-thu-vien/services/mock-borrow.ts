
import {
  mockBooks,
  updateAvailableCopies,
} from './mock-library';

export interface MockCopy {
  copyId: string;
  bookId: string;
  campusId: string;
  available: boolean;
}

export interface MockLoan {
  loanId: string;
  copyId: string;
  bookId: string;
  bookTitle: string;
  campusId: string;
  borrowDate: string;
  status: 'BORROWED' | 'RETURNED';
}

export interface BorrowResult {
  success: boolean;
  message: string;
  loan?: MockLoan;
}

const mockCopies: MockCopy[] = [
  { copyId: 'COPY001', bookId: 'BOOK001', campusId: 'CS1', available: true },
  { copyId: 'COPY002', bookId: 'BOOK001', campusId: 'CS1', available: true },
  { copyId: 'COPY003', bookId: 'BOOK001', campusId: 'CS1', available: true },
  { copyId: 'COPY004', bookId: 'BOOK001', campusId: 'CS1', available: true },
  { copyId: 'COPY005', bookId: 'BOOK001', campusId: 'CS1', available: true },
  { copyId: 'COPY006', bookId: 'BOOK001', campusId: 'CS1', available: false },
  { copyId: 'COPY007', bookId: 'BOOK001', campusId: 'CS1', available: false },
  { copyId: 'COPY008', bookId: 'BOOK001', campusId: 'CS1', available: false },
  { copyId: 'COPY009', bookId: 'BOOK001', campusId: 'CS1', available: false },
  { copyId: 'COPY010', bookId: 'BOOK001', campusId: 'CS1', available: false },
  { copyId: 'COPY011', bookId: 'BOOK002', campusId: 'CS1', available: false },
  { copyId: 'COPY012', bookId: 'BOOK003', campusId: 'CS1', available: true },
  { copyId: 'COPY013', bookId: 'BOOK004', campusId: 'CS2', available: true },
];

let mockLoans: MockLoan[] = [];

const MOCK_CAMPUS_ID = 'CS1';
let mockOnCampusWifi = true;

export function setMockCampusWifi(connected: boolean): void {
  mockOnCampusWifi = connected;
}

export function getMockLoans(): MockLoan[] {
  return [...mockLoans];
}

export function getMockCopies(): MockCopy[] {
  return mockCopies.map((copy) => ({ ...copy }));
}

export function borrowBook(bookId: string): BorrowResult {
  if (!mockOnCampusWifi) {
    return {
      success: false,
      message: 'Bạn phải kết nối Wi-Fi trong khuôn viên trường.',
    };
  }

  const book = mockBooks.find((item) => item.id === bookId);

  if (!book) {
    return {
      success: false,
      message: 'Không tìm thấy sách.',
    };
  }

  const inventory = book.inventories.find(
    (item) => item.campusId === MOCK_CAMPUS_ID,
  );

  if (!inventory) {
    return {
      success: false,
      message: 'Sách không có tại cơ sở hiện tại.',
    };
  }

  if (inventory.inLibraryOnly) {
    return {
      success: false,
      message: 'Sách chỉ được sử dụng tại thư viện.',
    };
  }

  if (inventory.availableCopies <= 0) {
    return {
      success: false,
      message: 'Sách hiện đã hết.',
    };
  }

  const availableCopy = mockCopies.find(
    (copy) =>
      copy.bookId === bookId &&
      copy.campusId === MOCK_CAMPUS_ID &&
      copy.available,
  );

  if (!availableCopy) {
    return {
      success: false,
      message: 'Không còn bản sách có thể mượn.',
    };
  }

  const updated = updateAvailableCopies(
    bookId,
    MOCK_CAMPUS_ID,
    -1,
  );

  if (!updated) {
    return {
      success: false,
      message: 'Không thể cập nhật số lượng sách.',
    };
  }

  availableCopy.available = false;

  const loan: MockLoan = {
    loanId: `LOAN${Date.now()}`,
    copyId: availableCopy.copyId,
    bookId: book.id,
    bookTitle: book.title,
    campusId: MOCK_CAMPUS_ID,
    borrowDate: new Date().toISOString(),
    status: 'BORROWED',
  };

  mockLoans = [...mockLoans, loan];

  return {
    success: true,
    message: `Mượn sách thành công. Mã bản sách: ${availableCopy.copyId}`,
    loan,
  };
}
