
import { useState } from 'react';

import {
  FlatList,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  Pressable,
} from 'react-native';

import { BookCard } from '../components/book-card';

import {
  borrowBook,
  getMockLoans,
  type MockLoan,
} from '../services/mock-borrow';

import { returnBook } from '../services/mock-return';

import {
  getMockReservations,
  getMockNotifications,
  markNotificationAsRead,
  type MockReservation,
  type MockNotification,
} from '../services/mock-reservation';

import { useLibraryState } from '../state/library-state';

export function LibraryScreen() {
  const {
    keyword,
    setKeyword,
    books,
    selectedBook,
    selectBook,
    closeBookDetail,
    clearSearch,
  } = useLibraryState();

  const [showDetail, setShowDetail] = useState(false);

  const [borrowMessage, setBorrowMessage] = useState('');
  const [borrowSuccess, setBorrowSuccess] = useState(false);

  const [returnMessage, setReturnMessage] = useState('');
  const [returnSuccess, setReturnSuccess] = useState(false);

  const [loans, setLoans] = useState<MockLoan[]>(getMockLoans());

  const [reservations, setReservations] = useState<MockReservation[]>(
    getMockReservations(),
  );

  const [notifications, setNotifications] = useState<MockNotification[]>(
    getMockNotifications(),
  );

  const [refreshKey, setRefreshKey] = useState(0);

  function refreshData() {
    setLoans(getMockLoans());
    setReservations(getMockReservations());
    setNotifications(getMockNotifications());
    setRefreshKey((value) => value + 1);
  }

  function handleReadNotification(notificationId: string) {
    const success = markNotificationAsRead(notificationId);

    if (success) {
      setNotifications(getMockNotifications());
    }
  }

  function handleSelectBook(id: string) {
    selectBook(id);
    setShowDetail(true);

    setBorrowMessage('');
    setBorrowSuccess(false);

    setReturnMessage('');
    setReturnSuccess(false);
  }

  function handleCloseDetail() {
    closeBookDetail();
    setShowDetail(false);

    setBorrowMessage('');
    setBorrowSuccess(false);
  }

  function handleBorrowBook() {
    if (!selectedBook) {
      return;
    }

    const result = borrowBook(selectedBook.id);

    setBorrowSuccess(result.success);
    setBorrowMessage(result.message);

    if (result.success) {
      refreshData();
    }
  }

  function handleReturnBook(loanId: string) {
    const result = returnBook(loanId);

    setReturnSuccess(result.success);

    const fineMessage =
      result.success && result.fine > 0
        ? ` Phí trả trễ: ${result.fine.toLocaleString('vi-VN')} đồng.`
        : '';

    setReturnMessage(result.message + fineMessage);

    if (result.success) {
      refreshData();
    }
  }

  const activeLoans = loans.filter(
    (loan) => loan.status === 'BORROWED',
  );

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" />

      <FlatList
        key={refreshKey}
        data={showDetail && selectedBook ? [] : books}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <BookCard
            book={item}
            onPress={handleSelectBook}
          />
        )}
        ListHeaderComponent={
          <View>
            <View style={styles.header}>
              <View>
                <Text style={styles.logo}>
                  Smart-Lib
                </Text>

                <Text style={styles.subtitle}>
                  Thư viện thông minh
                </Text>
              </View>

              <View style={styles.avatar}>
                <Text style={styles.avatarText}>
                  TV
                </Text>
              </View>
            </View>

            {showDetail && selectedBook ? (
              <View style={styles.detail}>
                <Text
                  style={styles.back}
                  onPress={handleCloseDetail}
                >
                  ‹ Quay lại danh sách
                </Text>

                <Text style={styles.detailTitle}>
                  {selectedBook.title}
                </Text>

                <Text style={styles.detailInfo}>
                  Mã sách: {selectedBook.id}
                </Text>

                <Text style={styles.detailInfo}>
                  Tác giả: {selectedBook.author}
                </Text>

                <Text style={styles.detailInfo}>
                  Nhà xuất bản: {selectedBook.publisher}
                </Text>

                <Text style={styles.detailInfo}>
                  Năm xuất bản: {selectedBook.publishYear}
                </Text>

                <Text style={styles.description}>
                  {selectedBook.description}
                </Text>

                <Text style={styles.sectionTitle}>
                  Tình trạng tại các cơ sở
                </Text>

                {selectedBook.inventories.map((inventory) => (
                  <View
                    key={inventory.campusId}
                    style={styles.inventory}
                  >
                    <Text style={styles.detailInfo}>
                      {inventory.campusName}
                    </Text>

                    <Text style={styles.inventoryCount}>
                      Số bản còn: {inventory.availableCopies}/
                      {inventory.totalCopies}
                    </Text>

                    {inventory.inLibraryOnly && (
                      <Text style={styles.warning}>
                        Chỉ được đọc tại thư viện
                      </Text>
                    )}
                  </View>
                ))}

                <View style={styles.borrowSection}>
                  <Text style={styles.borrowTitle}>
                    Đăng ký mượn sách
                  </Text>

                  <Pressable
                    onPress={handleBorrowBook}
                    style={({ pressed }) => [
                      styles.borrowButton,
                      pressed && styles.borrowButtonPressed,
                    ]}
                  >
                    <Text style={styles.borrowButtonText}>
                      MƯỢN SÁCH
                    </Text>
                  </Pressable>

                  {borrowMessage !== '' && (
                    <View
                      style={[
                        styles.messageBox,
                        borrowSuccess
                          ? styles.successBox
                          : styles.errorBox,
                      ]}
                    >
                      <Text
                        style={[
                          styles.borrowMessage,
                          {
                            color: borrowSuccess
                              ? '#16834A'
                              : '#D14343',
                          },
                        ]}
                      >
                        {borrowMessage}
                      </Text>
                    </View>
                  )}

                  <Text style={styles.mockNote}>
                    Chức năng mượn sách đang sử dụng dữ liệu mô phỏng.
                  </Text>
                </View>
              </View>
            ) : (
              <>
                <View style={styles.banner}>
                  <Text style={styles.bannerTitle}>
                    Xin chào!
                  </Text>

                  <Text style={styles.bannerText}>
                    Khám phá và tìm kiếm sách tại thư viện.
                  </Text>
                </View>

                <Text style={styles.sectionTitle}>
                  Tra cứu sách
                </Text>

                <TextInput
                  style={styles.searchInput}
                  value={keyword}
                  onChangeText={setKeyword}
                  placeholder="Nhập tên sách, tác giả hoặc nhà xuất bản..."
                  placeholderTextColor="#8995A3"
                  returnKeyType="search"
                />

                <Text style={styles.hint}>
                  Có thể tìm kiếm bằng tiếng Việt có dấu hoặc không dấu.
                </Text>

                <View style={styles.listHeader}>
                  <Text style={styles.sectionTitle}>
                    Danh sách sách
                  </Text>

                  <Text style={styles.resultCount}>
                    {books.length} kết quả
                  </Text>
                </View>
              </>
            )}
          </View>
        }
        ListEmptyComponent={
          !showDetail ? (
            <Text style={styles.empty}>
              Không tìm thấy sách phù hợp.
            </Text>
          ) : undefined
        }
        ListFooterComponent={
          !showDetail ? (
            <View style={styles.loanSection}>
              <Text style={styles.sectionTitle}>
                Sách đang mượn ({activeLoans.length})
              </Text>

              {activeLoans.length === 0 ? (
                <Text style={styles.empty}>
                  Bạn chưa có sách đang mượn.
                </Text>
              ) : (
                activeLoans.map((loan) => (
                  <View
                    key={loan.loanId}
                    style={styles.loanCard}
                  >
                    <Text style={styles.loanTitle}>
                      {loan.bookTitle}
                    </Text>

                    <Text style={styles.detailInfo}>
                      Mã bản sách: {loan.copyId}
                    </Text>

                    <Text style={styles.detailInfo}>
                      Mã lượt mượn: {loan.loanId}
                    </Text>

                    <Text style={styles.loanStatus}>
                      Đang mượn
                    </Text>

                    <Pressable
                      onPress={() => handleReturnBook(loan.loanId)}
                      style={({ pressed }) => [
                        styles.returnButton,
                        pressed && styles.borrowButtonPressed,
                      ]}
                    >
                      <Text style={styles.borrowButtonText}>
                        TRẢ SÁCH
                      </Text>
                    </Pressable>

                    {returnMessage !== '' && (
                      <View
                        style={[
                          styles.messageBox,
                          returnSuccess
                            ? styles.successBox
                            : styles.errorBox,
                        ]}
                      >
                        <Text
                          style={[
                            styles.borrowMessage,
                            {
                              color: returnSuccess
                                ? '#16834A'
                                : '#D14343',
                            },
                          ]}
                        >
                          {returnMessage}
                        </Text>
                      </View>
                    )}
                  </View>
                ))
              )}

              <Text style={styles.mockNote}>
                Chức năng trả sách đang sử dụng dữ liệu mô phỏng.
              </Text>

              {/* DANH SÁCH ĐẶT TRƯỚC */}
              <View style={styles.extraSection}>
                <Text style={styles.sectionTitle}>
                  Sách đã đặt trước ({reservations.length})
                </Text>

                {reservations.length === 0 ? (
                  <Text style={styles.empty}>
                    Bạn chưa có lượt đặt trước.
                  </Text>
                ) : (
                  reservations.map((reservation) => (
                    <View
                      key={reservation.reservationId}
                      style={styles.extraCard}
                    >
                      <Text style={styles.loanTitle}>
                        {reservation.bookTitle}
                      </Text>

                      <Text style={styles.detailInfo}>
                        Mã đặt trước: {reservation.reservationId}
                      </Text>

                      <Text style={styles.detailInfo}>
                        Cơ sở: {reservation.campusId}
                      </Text>

                      <Text
                        style={[
                          styles.reservationStatus,
                          reservation.status === 'READY'
                            ? styles.readyStatus
                            : styles.waitingStatus,
                        ]}
                      >
                        {reservation.status === 'READY'
                          ? 'SÁCH ĐÃ SẴN SÀNG'
                          : reservation.status === 'WAITING'
                            ? 'ĐANG CHỜ SÁCH'
                            : reservation.status === 'CANCELLED'
                              ? 'ĐÃ HỦY'
                              : 'ĐÃ NHẬN SÁCH'}
                      </Text>

                      {reservation.readyCopyId && (
                        <Text style={styles.detailInfo}>
                          Mã bản sách: {reservation.readyCopyId}
                        </Text>
                      )}
                    </View>
                  ))
                )}
              </View>

              {/* DANH SÁCH THÔNG BÁO */}
              <View style={styles.extraSection}>
                <Text style={styles.sectionTitle}>
                  Thông báo ({notifications.length})
                </Text>

                {notifications.length === 0 ? (
                  <Text style={styles.empty}>
                    Chưa có thông báo mới.
                  </Text>
                ) : (
                  notifications.map((notification) => (
                    <Pressable
                      key={notification.notificationId}
                      onPress={() =>
                        handleReadNotification(notification.notificationId)
                      }
                      style={[
                        styles.extraCard,
                        !notification.isRead && styles.unreadCard,
                      ]}
                    >
                      <Text style={styles.notificationTitle}>
                        {notification.title}
                      </Text>

                      <Text style={styles.detailInfo}>
                        {notification.message}
                      </Text>

                      <Text style={styles.notificationStatus}>
                        {notification.isRead
                          ? 'Đã đọc'
                          : 'Chưa đọc - Nhấn để đánh dấu đã đọc'}
                      </Text>
                    </Pressable>
                  ))
                )}
              </View>
            </View>
          ) : undefined
        }
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
      />

      {!showDetail && keyword.length > 0 && (
        <Text
          style={styles.clear}
          onPress={clearSearch}
        >
          Xóa tìm kiếm
        </Text>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F7FA',
  },

  listContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 40,
  },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 28,
  },

  logo: {
    color: '#1769AA',
    fontSize: 26,
    fontWeight: '800',
  },

  subtitle: {
    color: '#778495',
    marginTop: 3,
  },

  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#1769AA',
    justifyContent: 'center',
    alignItems: 'center',
  },

  avatarText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  banner: {
    backgroundColor: '#1769AA',
    padding: 25,
    borderRadius: 18,
    marginBottom: 28,
  },

  bannerTitle: {
    color: '#FFFFFF',
    fontSize: 25,
    fontWeight: '800',
    marginBottom: 8,
  },

  bannerText: {
    color: '#FFFFFF',
    fontSize: 15,
  },

  sectionTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: '#263445',
    marginBottom: 14,
  },

  searchInput: {
    backgroundColor: '#FFFFFF',
    borderRadius: 13,
    borderWidth: 1,
    borderColor: '#DCE3EA',
    paddingHorizontal: 16,
    paddingVertical: 15,
    fontSize: 15,
    color: '#263445',
  },

  hint: {
    color: '#8995A3',
    fontSize: 12,
    marginTop: 10,
    marginBottom: 30,
  },

  listHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 5,
  },

  resultCount: {
    color: '#1769AA',
    fontWeight: '600',
  },

  empty: {
    color: '#778495',
    textAlign: 'center',
    padding: 20,
  },

  clear: {
    color: '#1769AA',
    textAlign: 'center',
    padding: 12,
  },

  detail: {
    backgroundColor: '#FFFFFF',
    padding: 20,
    borderRadius: 16,
  },

  back: {
    color: '#1769AA',
    fontWeight: '700',
    marginBottom: 22,
  },

  detailTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: '#263445',
    marginBottom: 14,
  },

  detailInfo: {
    color: '#596879',
    marginBottom: 8,
    fontSize: 14,
  },

  description: {
    color: '#596879',
    marginTop: 12,
    lineHeight: 22,
  },

  inventory: {
    backgroundColor: '#F3F7FA',
    padding: 14,
    borderRadius: 10,
    marginBottom: 10,
  },

  inventoryCount: {
    color: '#16834A',
    fontWeight: '700',
    marginTop: 5,
  },

  warning: {
    color: '#B66A00',
    marginTop: 5,
    fontSize: 12,
  },

  borrowSection: {
    marginTop: 22,
    padding: 16,
    backgroundColor: '#F3F7FA',
    borderRadius: 14,
  },

  borrowTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#263445',
    marginBottom: 14,
  },

  borrowButton: {
    backgroundColor: '#1769AA',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 52,
  },

  borrowButtonPressed: {
    backgroundColor: '#0D4E83',
    opacity: 0.85,
  },

  borrowButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },

  messageBox: {
    padding: 12,
    borderRadius: 10,
    marginTop: 14,
  },

  successBox: {
    backgroundColor: '#E5F5EC',
  },

  errorBox: {
    backgroundColor: '#FCEAEA',
  },

  borrowMessage: {
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },

  mockNote: {
    color: '#8995A3',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 12,
  },

  loanSection: {
    marginTop: 30,
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
  },

  loanCard: {
    padding: 15,
    backgroundColor: '#F3F7FA',
    borderRadius: 12,
    marginBottom: 12,
  },

  loanTitle: {
    color: '#263445',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 10,
  },

  loanStatus: {
    color: '#16834A',
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 12,
  },

  returnButton: {
    backgroundColor: '#16834A',
    padding: 14,
    borderRadius: 10,
    alignItems: 'center',
  },

  extraSection: {
    marginTop: 25,
  },

  extraCard: {
    padding: 15,
    backgroundColor: '#F3F7FA',
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E1E8EF',
  },

  reservationStatus: {
    fontWeight: '800',
    marginTop: 8,
    marginBottom: 5,
  },

  readyStatus: {
    color: '#16834A',
  },

  waitingStatus: {
    color: '#B66A00',
  },

  notificationTitle: {
    color: '#263445',
    fontSize: 15,
    fontWeight: '800',
    marginBottom: 8,
  },

  notificationStatus: {
    color: '#1769AA',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 10,
  },

  unreadCard: {
    borderColor: '#1769AA',
    backgroundColor: '#EDF5FC',
  },
});
