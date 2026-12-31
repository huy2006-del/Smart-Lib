
import {
  borrowBook,
  getMockLoans,
  setMockCampusWifi,
} from './mock-borrow';

import {
  returnBook,
  setReturnMockWifi,
} from './mock-return';

import { getBookById } from './mock-library';

import {
  getMockReservations,
  getMockNotifications,
} from './mock-reservation';

let failedTests = 0;

function test(name: string, condition: boolean): void {
  console.log(`${condition ? 'PASS' : 'FAIL'} - ${name}`);

  if (!condition) {
    failedTests++;
  }
}

function setBorrowDate(loanId: string, daysAgo: number): void {
  const loan = getMockLoans().find(
    (item) => item.loanId === loanId,
  );

  if (loan) {
    loan.borrowDate = new Date(
      Date.now() - daysAgo * 24 * 60 * 60 * 1000,
    ).toISOString();
  }
}

console.log('\n===== KIỂM THỬ UC-06: TRẢ SÁCH =====\n');

// Chuẩn bị Wi-Fi mô phỏng
setMockCampusWifi(true);
setReturnMockWifi(true);

// Tạo lượt mượn
const borrowResult = borrowBook('BOOK001');

test(
  'Tạo lượt mượn để kiểm thử trả sách',
  borrowResult.success && !!borrowResult.loan,
);

if (!borrowResult.loan) {
  console.log('Không thể tiếp tục vì tạo lượt mượn thất bại.');
  process.exitCode = 1;
} else {
  const loanId = borrowResult.loan.loanId;
  const book = getBookById('BOOK001');

  const getAvailableCopies = () =>
    book?.inventories.find(
      (item) => item.campusId === 'CS1',
    )?.availableCopies ?? -1;

  const availableAfterBorrow = getAvailableCopies();

  // Test 1: Không có Wi-Fi
  setReturnMockWifi(false);

  const wifiResult = returnBook(loanId);

  test(
    'FR-06.1: Chặn trả sách khi không có Wi-Fi trường',
    !wifiResult.success,
  );

  // Test 2: Có Wi-Fi thì trả thành công
  setReturnMockWifi(true);

  const returnResult = returnBook(loanId);

  test(
    'Trả sách thành công khi đủ điều kiện',
    returnResult.success,
  );

  // Test 3: Kiểm tra trạng thái
  const returnedLoan = getMockLoans().find(
    (loan) => loan.loanId === loanId,
  );

  test(
    'Cập nhật trạng thái lượt mượn thành RETURNED',
    returnedLoan?.status === 'RETURNED',
  );

  // Test 4: Kiểm tra tồn kho
  const availableAfterReturn = getAvailableCopies();

  test(
    'Cộng lại một bản vào tồn kho sau khi trả',
    availableAfterReturn === availableAfterBorrow + 1,
  );

  // Test 5: Không trả hai lần
  const duplicateReturn = returnBook(loanId);

  test(
    'Không cho trả lại lượt mượn đã hoàn tất',
    !duplicateReturn.success,
  );

  // Test 6: Kiểm tra đặt trước và thông báo
  const readyReservation = getMockReservations().find(
    (item) => item.reservationId === 'RES001',
  );

  test(
    'FR-06.3: Lượt đặt trước chuyển từ WAITING sang READY',
    readyReservation?.status === 'READY',
  );

  test(
    'FR-06.3: Gắn đúng mã bản sách vào lượt đặt trước',
    !!readyReservation?.readyCopyId &&
      readyReservation.readyCopyId === returnedLoan?.copyId,
  );

  const reservationNotification = getMockNotifications().find(
    (item) =>
      item.reservationId === 'RES001' &&
      item.userId === 'USER001',
  );

  test(
    'FR-06.3: Tạo thông báo cho đúng bạn đọc đặt trước',
    !!reservationNotification,
  );

  test(
    'FR-06.3: Nội dung thông báo báo sách đã sẵn sàng',
    !!reservationNotification?.message.includes('đã sẵn sàng'),
  );

  // Test 7: Tạo lượt mượn mới để kiểm tra trả trễ
  const lateBorrowResult = borrowBook('BOOK001');

  test(
    'Tạo lượt mượn mới để kiểm tra phí trả trễ',
    lateBorrowResult.success && !!lateBorrowResult.loan,
  );

  if (lateBorrowResult.loan) {
    const lateLoanId = lateBorrowResult.loan.loanId;

    // Giả lập mượn 16 ngày trước.
    // Chính sách: 14 ngày miễn phí, 5.000 đồng/ngày.
    setBorrowDate(lateLoanId, 16);

    const lateReturnResult = returnBook(lateLoanId);

    test(
      'FR-06.2: Trả sách trễ được tính phí',
      lateReturnResult.success &&
        lateReturnResult.fine === 10000,
    );

    console.log('Phí trả trễ dự kiến: 10.000 đồng');
    console.log(
      `Phí trả trễ thực tế: ${lateReturnResult.fine} đồng`,
    );
  }

  console.log('\n===== KẾT THÚC KIỂM THỬ =====');

  console.log(
    `Số bản còn sau khi trả: ${getAvailableCopies()}/10`,
  );
}

console.log(`\nTổng số bài test lỗi: ${failedTests}`);

if (failedTests > 0) {
  process.exitCode = 1;
}
