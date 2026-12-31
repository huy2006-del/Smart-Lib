
import {
  borrowBook,
  getMockLoans,
  setMockCampusWifi,
} from './mock-borrow';

function test(name: string, condition: boolean): void {
  console.log(
    `${condition ? 'PASS' : 'FAIL'} - ${name}`,
  );
}

// Test 1: Không được mượn khi không có Wi-Fi trường
setMockCampusWifi(false);

const testWifi = borrowBook('BOOK001');

test(
  'FR-05.1: Chặn mượn khi không có Wi-Fi trường',
  !testWifi.success,
);

// Bật lại Wi-Fi mô phỏng
setMockCampusWifi(true);

// Test 2: Mượn sách thành công
const testBorrow = borrowBook('BOOK001');

test(
  'Mượn sách thành công khi đủ điều kiện',
  testBorrow.success,
);

// Test 3: Mỗi bản vật lý không được mượn trùng
const firstCopyId = testBorrow.loan?.copyId;

const secondBorrow = borrowBook('BOOK001');

test(
  'FR-05.3: Không cấp trùng bản sách đang được mượn',
  secondBorrow.success &&
    secondBorrow.loan?.copyId !== firstCopyId,
);

// Test 4: Không tìm thấy sách
const invalidBook = borrowBook('BOOK999');

test(
  'Từ chối mã sách không tồn tại',
  !invalidBook.success,
);

// Test 5: Kiểm tra danh sách lượt mượn
test(
  'Lưu được hai lượt mượn hợp lệ',
  getMockLoans().length === 2,
);
