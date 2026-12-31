
import {
  mockBooks,
  updateAvailableCopies,
} from './mock-library';

import {
  getMockLoans,
  setMockCampusWifi,
} from './mock-borrow';

import {
  processReturnedCopy,
} from './mock-reservation';

export interface ReturnResult {
  success: boolean;
  message: string;
  fine: number;
  loanId?: string;
  reservationReady?: boolean;
}

const MOCK_CAMPUS_ID = 'CS1';

// Hạn mượn 14 ngày, phí trễ 5.000 đồng/ngày.
const LOAN_DAYS = 14;
const FINE_PER_DAY = 5000;

export function returnBook(loanId: string): ReturnResult {
  // Kiểm tra Wi-Fi trường
  if (!getMockWifiStatus()) {
    return {
      success: false,
      message: 'Bạn phải kết nối Wi-Fi trong khuôn viên trường để trả sách.',
      fine: 0,
    };
  }

  const loans = getMockLoans();

  const loan = loans.find(
    (item) => item.loanId === loanId,
  );

  if (!loan) {
    return {
      success: false,
      message: 'Không tìm thấy lượt mượn.',
      fine: 0,
    };
  }

  if (loan.status === 'RETURNED') {
    return {
      success: false,
      message: 'Sách này đã được trả trước đó.',
      fine: 0,
      loanId,
    };
  }

  if (loan.campusId !== MOCK_CAMPUS_ID) {
    return {
      success: false,
      message: 'Không thể trả sách tại cơ sở hiện tại.',
      fine: 0,
    };
  }

  const book = mockBooks.find(
    (item) => item.id === loan.bookId,
  );

  if (!book) {
    return {
      success: false,
      message: 'Không tìm thấy thông tin sách.',
      fine: 0,
    };
  }

  const inventory = book.inventories.find(
    (item) => item.campusId === loan.campusId,
  );

  if (!inventory) {
    return {
      success: false,
      message: 'Không tìm thấy thông tin tồn kho.',
      fine: 0,
    };
  }

  // Tính số ngày đã mượn
  const borrowDate = new Date(loan.borrowDate);
  const today = new Date();

  const elapsedDays = Math.floor(
    (today.getTime() - borrowDate.getTime()) /
      (1000 * 60 * 60 * 24),
  );

  const lateDays = Math.max(
    0,
    elapsedDays - LOAN_DAYS,
  );

  const fine = lateDays * FINE_PER_DAY;

  // Cộng lại tồn kho
  const updated = updateAvailableCopies(
    loan.bookId,
    loan.campusId,
    1,
  );

  if (!updated) {
    return {
      success: false,
      message: 'Không thể cập nhật số lượng sách.',
      fine: 0,
    };
  }

  // Cập nhật trạng thái lượt mượn
  const updatedLoan = updateLoanStatus(loanId);

  if (!updatedLoan) {
    // Hoàn tác tồn kho nếu cập nhật lượt mượn thất bại
    updateAvailableCopies(
      loan.bookId,
      loan.campusId,
      -1,
    );

    return {
      success: false,
      message: 'Không thể cập nhật trạng thái trả sách.',
      fine: 0,
    };
  }

  // Kiểm tra người đang chờ đặt trước sách
  const readyReservation = processReturnedCopy(
    loan.bookId,
    loan.campusId,
    loan.copyId,
  );

  return {
    success: true,
    message:
      lateDays > 0
        ? `Trả sách thành công. Bạn trả trễ ${lateDays} ngày.`
        : 'Trả sách thành công. Không có phí trả trễ.',
    fine,
    loanId,
    reservationReady: readyReservation !== null,
  };
}

// Kiểm tra Wi-Fi giả lập
function getMockWifiStatus(): boolean {
  return isMockWifiConnected();
}

function isMockWifiConnected(): boolean {
  return mockWifiState();
}

function mockWifiState(): boolean {
  return wifiStatus;
}

let wifiStatus = true;

// Cho phép mô phỏng trạng thái Wi-Fi khi kiểm thử
export function setReturnMockWifi(connected: boolean): void {
  wifiStatus = connected;
  setMockCampusWifi(connected);
}

// Cập nhật trạng thái lượt mượn
function updateLoanStatus(loanId: string): boolean {
  const loans = getMockLoans();

  const loan = loans.find(
    (item) => item.loanId === loanId,
  );

  if (!loan || loan.status === 'RETURNED') {
    return false;
  }

  loan.status = 'RETURNED';

  return true;
}
