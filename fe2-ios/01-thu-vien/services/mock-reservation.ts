
import { mockBooks } from './mock-library';

export type ReservationStatus =
  | 'WAITING'
  | 'READY'
  | 'FULFILLED'
  | 'CANCELLED';

export interface MockReservation {
  reservationId: string;
  bookId: string;
  bookTitle: string;
  userId: string;
  userName: string;
  campusId: string;
  createdAt: string;
  status: ReservationStatus;
  readyCopyId?: string;
  readyAt?: string;
}

export interface MockNotification {
  notificationId: string;
  userId: string;
  title: string;
  message: string;
  createdAt: string;
  isRead: boolean;
  reservationId: string;
}

// Dữ liệu đặt trước giả lập ban đầu
const mockReservations: MockReservation[] = [
  {
    reservationId: 'RES001',
    bookId: 'BOOK001',
    bookTitle: 'Lập trình C++ cơ bản',
    userId: 'USER001',
    userName: 'Bạn đọc 001',
    campusId: 'CS1',
    createdAt: new Date().toISOString(),
    status: 'WAITING',
  },
];

const mockNotifications: MockNotification[] = [];

let reservationCounter = 2;
let notificationCounter = 1;

// Lấy danh sách đặt trước
export function getMockReservations(): MockReservation[] {
  return mockReservations.map(item => ({ ...item }));
}

// Lấy danh sách thông báo
export function getMockNotifications(): MockNotification[] {
  return mockNotifications.map(item => ({ ...item }));
}

// Tạo lượt đặt trước mới
export function createMockReservation(
  bookId: string,
  userId: string,
  userName: string,
  campusId: string,
): MockReservation | null {
 const book = mockBooks.find(item => item.id === bookId);

  if (!book) {
    return null;
  }

  const alreadyWaiting = mockReservations.some(
    item =>
      item.bookId === bookId &&
      item.userId === userId &&
      item.campusId === campusId &&
      (item.status === 'WAITING' || item.status === 'READY'),
  );

  if (alreadyWaiting) {
    return null;
  }

  const reservation: MockReservation = {
    reservationId: `RES${String(reservationCounter++).padStart(3, '0')}`,
    bookId,
    bookTitle: book.title,
    userId,
    userName,
    campusId,
    createdAt: new Date().toISOString(),
    status: 'WAITING',
  };

  mockReservations.push(reservation);

  return { ...reservation };
}

// Xử lý khi sách được trả lại
export function processReturnedCopy(
  bookId: string,
  campusId: string,
  copyId: string,
): MockReservation | null {
  const reservation = mockReservations.find(
    item =>
      item.bookId === bookId &&
      item.campusId === campusId &&
      item.status === 'WAITING',
  );

  // Không có người đặt trước đang chờ
  if (!reservation) {
    return null;
  }

  // Chuyển lượt đặt trước sang READY
  reservation.status = 'READY';
  reservation.readyCopyId = copyId;
  reservation.readyAt = new Date().toISOString();

  // Tạo thông báo cho bạn đọc
  mockNotifications.push({
    notificationId: `NOTI${String(notificationCounter++).padStart(3, '0')}`,
    userId: reservation.userId,
    title: 'Sách đã sẵn sàng',
    message: `Sách "${reservation.bookTitle}" đã sẵn sàng. Vui lòng đến thư viện nhận sách.`,
    createdAt: new Date().toISOString(),
    isRead: false,
    reservationId: reservation.reservationId,
  });

  return { ...reservation };
}

// Đánh dấu thông báo đã đọc
export function markNotificationAsRead(
  notificationId: string,
): boolean {
  const notification = mockNotifications.find(
    item => item.notificationId === notificationId,
  );

  if (!notification) {
    return false;
  }

  notification.isRead = true;
  return true;
}

// Hủy lượt đặt trước
export function cancelMockReservation(
  reservationId: string,
): boolean {
  const reservation = mockReservations.find(
    item => item.reservationId === reservationId,
  );

  if (!reservation || reservation.status !== 'WAITING') {
    return false;
  }

  reservation.status = 'CANCELLED';
  return true;
}
