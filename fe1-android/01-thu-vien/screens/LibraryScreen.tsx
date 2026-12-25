import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
    Alert,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import { EmptyView, ErrorView, LoadingView } from "../components/StateFeedback";
import {
    useBorrowBook,
    useCampuses,
    useCancelReservation,
    useCreateReservation,
    useMyFines,
    useMyLoans,
    useMyReservations,
    useRenewLoan,
    useReturnLoan,
    useSearchTitles,
} from "../hooks/useLibrary";
import { LibraryTabKey, useLibraryFilterState } from "../state/useLibraryFilterState";
import { BookTitle } from "../types/library";

const TABS: { key: LibraryTabKey; label: string }[] = [
  { key: "search", label: "Tra cứu" },
  { key: "loans", label: "Đang mượn" },
  { key: "reservations", label: "Đặt trước" },
  { key: "fines", label: "Phí phạt" },
];

export default function LibraryScreen() {
  const router = useRouter();
  const {
    activeTab,
    setActiveTab,
    searchQuery,
    setSearchQuery,
    selectedCampusId,
    setSelectedCampusId,
  } = useLibraryFilterState();

  const [selectedBook, setSelectedBook] = useState<BookTitle | null>(null);
  const [scanModalVisible, setScanModalVisible] = useState(false);
  const [mockBarcodeInput, setMockBarcodeInput] = useState("UTH-LIB-009911");

  const campusesQuery = useCampuses();
  const titlesQuery = useSearchTitles(searchQuery, selectedCampusId);
  const loansQuery = useMyLoans();
  const reservationsQuery = useMyReservations();
  const finesQuery = useMyFines();

  const borrowMutation = useBorrowBook();
  const returnMutation = useReturnLoan();
  const renewMutation = useRenewLoan();
  const createResMutation = useCreateReservation();
  const cancelResMutation = useCancelReservation();

  const handleMockBorrow = () => {
    const barcode = mockBarcodeInput.trim();
    if (!barcode) {
      Alert.alert("Thiếu thông tin", "Vui lòng nhập mã bản sách.");
      return;
    }
    if (borrowMutation.isPending) return;

    borrowMutation.mutate(
      { barcode },
      {
        onSuccess: (loan) => {
          setScanModalVisible(false);
          Alert.alert("Mượn sách thành công", `Mã bản sách: ${loan.barcode}`);
        },
        onError: (err: any) =>
          Alert.alert("Lỗi", err?.message ?? "Không thể mượn sách"),
      }
    );
  };

  const handleReserve = (book: BookTitle) => {
    if (createResMutation.isPending) return;
    createResMutation.mutate(book, {
      onSuccess: () => {
        setSelectedBook(null);
        setActiveTab("reservations");
        Alert.alert("Thành công", "Đã tạo phiếu đặt trước.");
      },
      onError: (err: any) =>
        Alert.alert("Thông báo", err?.message ?? "Không thể đặt trước"),
    });
  };

  return (
    <SafeAreaView style={styles.container} edges={["top"]}>
      <View style={styles.header}>
        <View>
          <Text style={styles.headerTitle}>Thư viện UTH</Text>
          <Text style={styles.headerSub}>
            Tra cứu, mượn trả & theo dõi hạn mức
          </Text>
        </View>
        <Pressable
          style={styles.scanBtn}
          onPress={() => setScanModalVisible(true)}
        >
          <Ionicons name="barcode-outline" size={18} color="#FFFFFF" />
          <Text style={styles.scanBtnText}>Quét mượn</Text>
        </Pressable>
      </View>

      <View style={styles.tabBar}>
        {TABS.map((tab) => {
          const active = activeTab === tab.key;
          return (
            <Pressable
              key={tab.key}
              style={[styles.tabItem, active && styles.tabItemActive]}
              onPress={() => setActiveTab(tab.key)}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* TAB TRA CỨU */}
      {activeTab === "search" && (
        <View style={styles.flex}>
          <View style={styles.searchBox}>
            <Ionicons
              name="search-outline"
              size={18}
              color={colors.textSecondary}
            />
            <TextInput
              style={styles.searchInput}
              placeholder="Tìm tên sách, tác giả, ISBN..."
              placeholderTextColor={colors.textSecondary}
              value={searchQuery}
              onChangeText={setSearchQuery}
            />
            {!!searchQuery && (
              <Pressable onPress={() => setSearchQuery("")}>
                <Ionicons
                  name="close-circle"
                  size={18}
                  color={colors.textSecondary}
                />
              </Pressable>
            )}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipScroll}
            contentContainerStyle={styles.chipRow}
          >
            {(campusesQuery.data ?? []).map((campus) => {
              const selected = campus.id === selectedCampusId;
              return (
                <Pressable
                  key={campus.id}
                  style={[styles.chip, selected && styles.chipActive]}
                  onPress={() => setSelectedCampusId(campus.id)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      selected && styles.chipTextActive,
                    ]}
                  >
                    {campus.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <ScrollView contentContainerStyle={styles.listContent}>
            {titlesQuery.isLoading ? (
              <LoadingView label="Đang tìm sách..." />
            ) : titlesQuery.isError ? (
              <ErrorView
                message="Lỗi tải danh mục sách"
                onRetry={() => titlesQuery.refetch()}
              />
            ) : (titlesQuery.data ?? []).length === 0 ? (
              <EmptyView
                title="Không tìm thấy sách"
                subtitle="Thử đổi từ khóa hoặc cơ sở khác."
              />
            ) : (
              (titlesQuery.data ?? []).map((book) => {
                const available = book.availableCopies > 0;
                return (
                  <Pressable
                    key={book.id}
                    style={styles.card}
                    onPress={() => setSelectedBook(book)}
                  >
                    <View style={styles.cardHeader}>
                      <Text style={styles.categoryBadge}>
                        {book.category}
                      </Text>
                      <View
                        style={[
                          styles.stockBadge,
                          {
                            backgroundColor: available ? "#DCFCE7" : "#FEE2E2",
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.stockText,
                            {
                              color: available
                                ? colors.success
                                : colors.error,
                            },
                          ]}
                        >
                          {available
                            ? `Còn ${book.availableCopies}/${book.totalCopies} bản`
                            : "Hết bản sẵn"}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.cardTitle}>{book.title}</Text>
                    <Text style={styles.cardMeta}>
                      Tác giả: {book.author}
                    </Text>
                    <Text style={styles.cardMeta}>
                      ISBN: {book.isbn} • {book.campusName}
                    </Text>
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </View>
      )}
      {/* TAB ĐANG MƯỢN */}
      {activeTab === "loans" && (
        <ScrollView contentContainerStyle={styles.listContent}>
          {loansQuery.isLoading ? (
            <LoadingView />
          ) : loansQuery.isError ? (
            <ErrorView
              message="Lỗi tải danh sách mượn"
              onRetry={() => loansQuery.refetch()}
            />
          ) : (loansQuery.data ?? []).length === 0 ? (
            <EmptyView title="Bạn chưa mượn cuốn sách nào" />
          ) : (
            (loansQuery.data ?? []).map((loan) => {
              const overdue =
                loan.status === "OVERDUE" || loan.daysLeft < 0;
              const canRenew =
                !overdue && loan.renewCount < loan.maxRenewals;

              return (
                <View key={loan.id} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <Text style={styles.barcodeTag}>
                      Mã bản sách: {loan.barcode}
                    </Text>
                    <Text
                      style={[
                        styles.statusText,
                        {
                          color: overdue ? colors.error : colors.success,
                        },
                      ]}
                    >
                      {overdue
                        ? `Quá hạn ${Math.abs(loan.daysLeft)} ngày`
                        : `Còn ${loan.daysLeft} ngày`}
                    </Text>
                  </View>

                  <Text style={styles.cardTitle}>{loan.bookTitle}</Text>
                  <Text style={styles.cardMeta}>
                    Hạn trả: {loan.dueDate} • Gia hạn: {loan.renewCount}/
                    {loan.maxRenewals}
                  </Text>

                  <View style={styles.actionRow}>
                    <Pressable
                      style={[
                        styles.outlineBtn,
                        (!canRenew || renewMutation.isPending) &&
                          styles.btnDisabled,
                      ]}
                      disabled={!canRenew || renewMutation.isPending}
                      onPress={() =>
                        renewMutation.mutate(loan.id, {
                          onSuccess: () =>
                            Alert.alert(
                              "Thành công",
                              "Đã gia hạn thêm 14 ngày."
                            ),
                          onError: (err: any) =>
                            Alert.alert(
                              "Lỗi",
                              err?.message ?? "Không thể gia hạn sách."
                            ),
                        })
                      }
                    >
                      <Text style={styles.outlineBtnText}>Gia hạn</Text>
                    </Pressable>

                    <Pressable
                      style={[
                        styles.primaryBtn,
                        returnMutation.isPending && styles.btnDisabled,
                      ]}
                      disabled={returnMutation.isPending}
                      onPress={() =>
                        Alert.alert(
                          "Xác nhận trả sách",
                          `Bạn có chắc muốn trả bản sách ${loan.barcode}?`,
                          [
                            { text: "Không", style: "cancel" },
                            {
                              text: "Trả sách",
                              onPress: () =>
                                returnMutation.mutate(
                                  {
                                    loanId: loan.id,
                                    barcode: loan.barcode,
                                  },
                                  {
                                    onSuccess: () =>
                                      Alert.alert(
                                        "Đã trả sách",
                                        `Bản sách ${loan.barcode} đã hoàn trả.`
                                      ),
                                    onError: (err: any) =>
                                      Alert.alert(
                                        "Lỗi",
                                        err?.message ??
                                          "Không thể hoàn trả sách."
                                      ),
                                  }
                                ),
                            },
                          ]
                        )
                      }
                    >
                      <Text style={styles.primaryBtnText}>Trả sách</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}

      {/* TAB ĐẶT TRƯỚC */}
      {activeTab === "reservations" && (
        <ScrollView contentContainerStyle={styles.listContent}>
          {reservationsQuery.isLoading ? (
            <LoadingView />
          ) : reservationsQuery.isError ? (
            <ErrorView
              message="Lỗi tải danh sách đặt trước"
              onRetry={() => reservationsQuery.refetch()}
            />
          ) : (reservationsQuery.data ?? []).length === 0 ? (
            <EmptyView title="Chưa có phiếu đặt trước" />
          ) : (
            (reservationsQuery.data ?? []).map((res) => (
              <View key={res.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text style={styles.barcodeTag}>{res.campusName}</Text>
                  <Text
                    style={[
                      styles.statusText,
                      {
                        color:
                          res.status === "READY"
                            ? colors.success
                            : colors.accent,
                      },
                    ]}
                  >
                    {res.status === "READY"
                      ? "Sẵn sàng nhận sách"
                      : res.status === "MANAGED_BY_ILS"
                      ? "Quản lý bởi ILS"
                      : "Đang chờ sách"}
                  </Text>
                </View>
                <Text style={styles.cardTitle}>{res.bookTitle}</Text>
                <Text style={styles.cardMeta}>Ngày đặt: {res.createdAt}</Text>
                {res.expiresAt ? (
                  <Text style={[styles.cardMeta, { color: colors.warning }]}>
                    Hạn giữ sách đến: {res.expiresAt}
                  </Text>
                ) : null}
                <View style={styles.actionRow}>
                  <Pressable
                    style={[
                      styles.outlineBtn,
                      cancelResMutation.isPending && styles.btnDisabled,
                    ]}
                    disabled={cancelResMutation.isPending}
                    onPress={() =>
                      Alert.alert(
                        "Xác nhận hủy",
                        "Bạn có chắc muốn hủy phiếu đặt trước này?",
                        [
                          { text: "Không", style: "cancel" },
                          {
                            text: "Hủy phiếu",
                            style: "destructive",
                            onPress: () =>
                              cancelResMutation.mutate(res.id, {
                                onSuccess: () =>
                                  Alert.alert(
                                    "Đã hủy",
                                    "Phiếu đặt trước đã được hủy."
                                  ),
                                onError: (err: any) =>
                                  Alert.alert(
                                    "Lỗi",
                                    err?.message ??
                                      "Không thể hủy phiếu đặt trước."
                                  ),
                              }),
                          },
                        ]
                      )
                    }
                  >
                    <Text style={styles.outlineBtnText}>Hủy đặt trước</Text>
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}

      {/* TAB PHÍ PHẠT */}
      {activeTab === "fines" && (
        <ScrollView contentContainerStyle={styles.listContent}>
          {finesQuery.isLoading ? (
            <LoadingView />
          ) : finesQuery.isError ? (
            <ErrorView
              message="Lỗi tải danh sách phí phạt"
              onRetry={() => finesQuery.refetch()}
            />
          ) : (finesQuery.data ?? []).length === 0 ? (
            <EmptyView title="Không có khoản phạt nào" />
          ) : (
            (finesQuery.data ?? []).map((fine) => (
              <View key={fine.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <Text
                    style={[styles.statusText, { color: colors.error }]}
                  >
                    Chưa thanh toán
                  </Text>
                  <Text style={styles.fineAmount}>
                    {fine.amount.toLocaleString("vi-VN")} đ
                  </Text>
                </View>
                <Text style={styles.cardTitle}>{fine.bookTitle}</Text>
                <Text style={styles.cardMeta}>{fine.reason}</Text>
                <View style={styles.actionRow}>
                  <Pressable
                    style={styles.primaryBtn}
                    onPress={() => router.push("/(tabs)/wallet")}
                  >
                    <Text style={styles.primaryBtnText}>
                      Thanh toán ngay (Ví/QR)
                    </Text>
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </ScrollView>
      )}
      {/* MODAL CHI TIẾT SÁCH */}
      <Modal
        visible={!!selectedBook}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedBook(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            {selectedBook ? (
              <>
                <Text style={styles.modalTitle}>
                  {selectedBook.title}
                </Text>
                <Text style={styles.modalDesc}>
                  Tác giả: {selectedBook.author}
                </Text>
                <Text style={styles.modalDesc}>
                  ISBN: {selectedBook.isbn} • NXB {selectedBook.publisher}
                </Text>
                <Text style={styles.modalDesc}>
                  Cơ sở: {selectedBook.campusName}
                </Text>
                {!!selectedBook.description && (
                  <Text style={styles.modalDesc}>
                    {selectedBook.description}
                  </Text>
                )}

                <View style={styles.modalActions}>
                  <Pressable
                    style={styles.outlineBtn}
                    onPress={() => setSelectedBook(null)}
                  >
                    <Text style={styles.outlineBtnText}>Đóng</Text>
                  </Pressable>

                  {selectedBook.availableCopies > 0 ? (
                    <Pressable
                      style={styles.primaryBtn}
                      onPress={() => {
                        setSelectedBook(null);
                        setScanModalVisible(true);
                      }}
                    >
                      <Text style={styles.primaryBtnText}>Mượn sách</Text>
                    </Pressable>
                  ) : (
                    <Pressable
                      style={[
                        styles.primaryBtn,
                        createResMutation.isPending && styles.btnDisabled,
                      ]}
                      disabled={createResMutation.isPending}
                      onPress={() => handleReserve(selectedBook)}
                    >
                      <Text style={styles.primaryBtnText}>
                        {createResMutation.isPending
                          ? "Đang xử lý..."
                          : "Đặt trước"}
                      </Text>
                    </Pressable>
                  )}
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* MODAL NHẬP MÃ BẢN SÁCH */}
      <Modal
        visible={scanModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setScanModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalTitle}>Quét mã vạch bản sách (Mock Tuần 1)</Text>
            <Text style={styles.modalDesc}>
              Nhập mã barcode bản sách để test luồng mượn:
            </Text>
            <TextInput
              style={styles.modalInput}
              value={mockBarcodeInput}
              onChangeText={setMockBarcodeInput}
              placeholder="VD: UTH-LIB-009911"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="characters"
              autoCorrect={false}
            />

            <View style={styles.modalActions}>
              <Pressable
                style={styles.outlineBtn}
                onPress={() => setScanModalVisible(false)}
              >
                <Text style={styles.outlineBtnText}>Đóng</Text>
              </Pressable>
              <Pressable
                style={[
                  styles.primaryBtn,
                  borrowMutation.isPending && styles.btnDisabled,
                ]}
                disabled={borrowMutation.isPending}
                onPress={handleMockBorrow}
              >
                <Text style={styles.primaryBtnText}>
                  {borrowMutation.isPending ? "Đang mượn..." : "Xác nhận mượn"}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    fontSize: fontSize.xl,
    fontWeight: "700",
    color: colors.primary,
  },
  headerSub: { fontSize: fontSize.xs, color: colors.textSecondary },
  scanBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  scanBtnText: {
    color: "#FFFFFF",
    fontWeight: "600",
    fontSize: fontSize.sm,
  },
  tabBar: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tabItem: {
    flex: 1,
    paddingVertical: spacing.sm + 2,
    alignItems: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  tabItemActive: { borderBottomColor: colors.primary },
  tabText: {
    fontSize: fontSize.sm,
    color: colors.textSecondary,
    fontWeight: "500",
  },
  tabTextActive: { color: colors.primary, fontWeight: "700" },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    height: 44,
    gap: spacing.sm,
  },
  searchInput: { flex: 1, fontSize: fontSize.sm, color: colors.text },
  chipScroll: { maxHeight: 48, marginTop: spacing.sm },
  chipRow: {
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
    alignItems: "center",
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    fontWeight: "600",
  },
  chipTextActive: { color: "#FFFFFF" },
  listContent: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  cardHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  categoryBadge: {
    fontSize: fontSize.xs,
    color: colors.primary,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    overflow: "hidden",
    fontWeight: "600",
  },
  barcodeTag: {
    fontSize: fontSize.xs,
    color: colors.textSecondary,
    fontWeight: "600",
  },
  stockBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
  },
  stockText: { fontSize: fontSize.xs, fontWeight: "700" },
  statusText: { fontSize: fontSize.xs, fontWeight: "700" },
  cardTitle: {
    fontSize: fontSize.md,
    fontWeight: "700",
    color: colors.text,
    marginTop: 2,
  },
  cardMeta: { fontSize: fontSize.xs, color: colors.textSecondary },
  fineAmount: {
    fontSize: fontSize.md,
    fontWeight: "700",
    color: colors.error,
  },
  actionRow: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
  },
  primaryBtnText: {
    color: "#FFFFFF",
    fontSize: fontSize.xs,
    fontWeight: "700",
  },
  outlineBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
  },
  outlineBtnText: {
    color: colors.text,
    fontSize: fontSize.xs,
    fontWeight: "600",
  },
  btnDisabled: { opacity: 0.45 },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.45)",
    justifyContent: "center",
    padding: spacing.md,
  },
  modalBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modalTitle: {
    fontSize: fontSize.lg,
    fontWeight: "700",
    color: colors.text,
  },
  modalDesc: {
    fontSize: fontSize.sm,
    color: colors.text,
    lineHeight: 20,
    marginTop: spacing.xs,
  },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    height: 44,
    fontSize: fontSize.sm,
    color: colors.text,
    marginTop: spacing.xs,
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    gap: spacing.sm,
    marginTop: spacing.md,
  },
});