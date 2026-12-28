import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { fontSize, radius, spacing } from "../../src/shared/theme";
import { BarcodeScannerModal } from "../components/BarcodeScannerModal";
import {
  EmptyView,
  ErrorView,
  LoadingView,
} from "../components/StateFeedback";
import {
  useBorrowBook,
  useCancelReservation,
  useCreateReservation,
  useMyLoans,
  useMyReservations,
  useRenewLoan,
  useReturnLoan,
  useSearchTitles,
} from "../hooks/useLibrary";
import { MOCK_HISTORY, MOCK_TITLES } from "../mocks/library.mock";
import {
  BookTitle,
  LoanItem,
  ReservationItem,
} from "../types/library";

const TEAL = "#0E6363";
const TEAL_DARK = "#124E4E";
const TEAL_LIGHT = "#E6F2F2";
const TEAL_MINT = "#DCECE9";
const BG_PAGE = "#F6F8F6";
const BORDER_COLOR = "#E2E8E4";
const TEXT_DARK = "#111827";
const TEXT_MUTED = "#64748B";
const DANGER = "#DC2626";
const SUCCESS = "#15803D";
const WARNING = "#D97706";

const h = React.createElement;

function renderBookCover(
  authorTop: string,
  title: string,
  theme: "light_teal" | "dark_teal",
  size: "sm" | "md" | "lg" = "md"
) {
  const isDark = theme === "dark_teal";

  const boxStyle =
    size === "lg"
      ? styles.coverLg
      : size === "sm"
      ? styles.coverSm
      : styles.coverMd;

  return h(
    View,
    {
      style: [
        boxStyle,
        {
          backgroundColor: isDark ? TEAL_DARK : "#EEF3F1",
        },
      ],
    },
    h(
      Text,
      {
        numberOfLines: 1,
        style: [
          styles.coverAuthor,
          {
            color: isDark
              ? "rgba(255,255,255,0.75)"
              : TEXT_MUTED,
          },
        ],
      },
      authorTop
    ),
    h(
      Text,
      {
        numberOfLines: 3,
        style: [
          size === "lg"
            ? styles.coverTitleLg
            : styles.coverTitle,
          {
            color: isDark ? "#FFFFFF" : TEXT_DARK,
          },
        ],
      },
      title
    ),
    h(View, {
      style: [
        styles.coverDecorCircle,
        {
          backgroundColor: isDark
            ? "rgba(255,255,255,0.12)"
            : "rgba(14,99,99,0.16)",
        },
      ],
    })
  );
}

export default function LibraryScreen() {
  const router = useRouter();

  const [mainTab, setMainTab] = useState<"search" | "my_books">(
    "search"
  );

  const [subTab, setSubTab] = useState<
    "loans" | "reservations" | "history" | "favorites"
  >("loans");

  const [searchQuery, setSearchQuery] = useState("giải thuật");
  const [onlyCs1, setOnlyCs1] = useState(true);
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const [onlyPrinted, setOnlyPrinted] = useState(false);

  const [detailBook, setDetailBook] = useState<BookTitle | null>(null);
  const [selectedCampusCode, setSelectedCampusCode] =
    useState<string>("CS1");

  const [favoriteIds, setFavoriteIds] = useState<string[]>([
    "title-001",
    "title-002",
    "title-004",
  ]);

  const [scannerState, setScannerState] = useState<{
    visible: boolean;
    mode: "borrow" | "return";
    loan?: LoanItem;
  }>({
    visible: false,
    mode: "borrow",
  });

  const titlesQuery = useSearchTitles({
    query: searchQuery,
    onlyCs1,
    onlyAvailable,
    onlyPrinted,
  });

  const loansQuery = useMyLoans();
  const reservationsQuery = useMyReservations();

  const borrowMutation = useBorrowBook();
  const returnMutation = useReturnLoan();
  const renewMutation = useRenewLoan();
  const reserveMutation = useCreateReservation();
  const cancelResMutation = useCancelReservation();

  const titlesList: BookTitle[] =
    titlesQuery.data ?? new Array<BookTitle>();

  const loansList: LoanItem[] =
    loansQuery.data ?? new Array<LoanItem>();

  const reservationsList: ReservationItem[] =
    reservationsQuery.data ?? new Array<ReservationItem>();

  const favoriteBooks = MOCK_TITLES.filter((book) =>
    favoriteIds.includes(book.id)
  );

  const toggleFavorite = (bookId: string) => {
    setFavoriteIds((prev) =>
      prev.includes(bookId)
        ? prev.filter((id) => id !== bookId)
        : [...prev, bookId]
    );
  };

  const openBookDetail = (book: BookTitle) => {
    const firstCampus = book.stocks[0]?.campusCode ?? "CS1";

    setSelectedCampusCode(firstCampus);
    setDetailBook(book);
  };

  const handleConfirmBarcode = (barcode: string) => {
    if (scannerState.mode === "borrow") {
      if (borrowMutation.isPending) return;

      borrowMutation.mutate(
        { barcode },
        {
          onSuccess: (loan) => {
            setScannerState({
              visible: false,
              mode: "borrow",
            });

            setMainTab("my_books");
            setSubTab("loans");

            Alert.alert(
              "Mượn sách thành công",
              `Mã bản sách: ${loan.barcode}`
            );
          },
          onError: (err: any) =>
            Alert.alert(
              "Lỗi",
              err?.message ?? "Không thể mượn sách"
            ),
        }
      );
    } else if (
      scannerState.mode === "return" &&
      scannerState.loan
    ) {
      if (returnMutation.isPending) return;

      returnMutation.mutate(
        {
          loanId: scannerState.loan.id,
          barcode,
        },
        {
          onSuccess: () => {
            setScannerState({
              visible: false,
              mode: "borrow",
            });

            Alert.alert(
              "Đã trả sách",
              `Bản sách ${barcode} đã được hoàn trả.`
            );
          },
          onError: (err: any) =>
            Alert.alert(
              "Lỗi",
              err?.message ?? "Không thể trả sách"
            ),
        }
      );
    }
  };

  if (detailBook) {
    const isFav = favoriteIds.includes(detailBook.id);

    const activeStock =
      detailBook.stocks.find(
        (stock) => stock.campusCode === selectedCampusCode
      ) ?? detailBook.stocks[0];

    const campusLabel = activeStock?.campusName ?? "Cơ sở 1";

    return h(
      SafeAreaView,
      {
        style: styles.container,
        edges: ["top"],
      },
      h(
        View,
        { style: styles.detailNav },
        h(
          View,
          { style: styles.detailNavLeft },
          h(
            Pressable,
            {
              onPress: () => setDetailBook(null),
              style: styles.iconHit,
            },
            h(Ionicons, {
              name: "arrow-back",
              size: 22,
              color: TEXT_DARK,
            })
          ),
          h(
            Text,
            { style: styles.detailNavTitle },
            "Chi tiết sách"
          )
        ),
        h(
          Pressable,
          {
            onPress: () => toggleFavorite(detailBook.id),
            style: styles.iconHit,
          },
          h(Ionicons, {
            name: isFav ? "heart" : "heart-outline",
            size: 22,
            color: isFav ? DANGER : TEXT_DARK,
          })
        )
      ),

      h(
        ScrollView,
        { contentContainerStyle: styles.detailScroll },
        h(
          View,
          { style: styles.detailHeroBanner },
          renderBookCover(
            detailBook.coverAuthorTop,
            detailBook.coverTitle,
            detailBook.coverTheme,
            "lg"
          ),
          h(
            View,
            { style: styles.detailHeroInfo },
            h(
              Text,
              { style: styles.detailMainTitle },
              detailBook.title
            ),
            h(
              Text,
              { style: styles.detailAuthorText },
              detailBook.author
            ),
            h(
              Text,
              { style: styles.detailTagLine },
              `${detailBook.bookType} • ${detailBook.subject}`
            )
          )
        ),

        h(
          View,
          { style: styles.detailSection },
          h(
            Text,
            { style: styles.sectionHeading },
            "Tình trạng theo cơ sở"
          ),
          ...detailBook.stocks.map((stock, index) => {
            const isSelected =
              stock.campusCode === selectedCampusCode;

            return h(
              Pressable,
              {
                key: stock.campusId,
                style: [
                  styles.campusRadioRow,
                  index > 0 && styles.borderTop,
                ],
                onPress: () =>
                  setSelectedCampusCode(stock.campusCode),
              },
              h(
                View,
                { style: styles.campusLeft },
                h(Ionicons, {
                  name: isSelected
                    ? "radio-button-on"
                    : "radio-button-off",
                  size: 20,
                  color: isSelected ? TEAL : "#CBD5E1",
                }),
                h(
                  Text,
                  { style: styles.campusNameText },
                  stock.campusName
                ),
                h(
                  Text,
                  { style: styles.shelfPipe },
                  "|"
                ),
                h(
                  Text,
                  { style: styles.shelfText },
                  stock.shelfLocation ?? "—"
                )
              ),
              stock.total === 0
                ? h(
                    Text,
                    { style: styles.stockNoneText },
                    "Không có"
                  )
                : stock.available > 0
                ? h(
                    View,
                    { style: styles.stockAvailBadge },
                    h(
                      Text,
                      { style: styles.stockAvailText },
                      `${stock.available}/${stock.total} còn`
                    )
                  )
                : h(
                    View,
                    { style: styles.stockOutRight },
                    h(
                      Text,
                      { style: styles.stockOutTitle },
                      "Hết sách"
                    ),
                    h(
                      Text,
                      { style: styles.stockOutSub },
                      `Dự kiến về ${stock.earliestReturnDate ?? "sớm"}`
                    )
                  )
            );
          })
        ),

        h(
          View,
          { style: styles.detailSection },
          h(
            Text,
            { style: styles.sectionHeading },
            "Thông tin sách"
          ),
          h(
            View,
            { style: styles.infoRow },
            h(
              Text,
              { style: styles.infoLabel },
              "ISBN"
            ),
            h(
              Text,
              { style: styles.infoValue },
              detailBook.isbn
            )
          ),
          h(
            View,
            { style: styles.infoRow },
            h(
              Text,
              { style: styles.infoLabel },
              "Năm"
            ),
            h(
              Text,
              { style: styles.infoValue },
              detailBook.edition
                ? `${detailBook.publishYear} · ${detailBook.edition}`
                : `${detailBook.publishYear}`
            )
          ),
          h(
            View,
            { style: styles.infoRow },
            h(
              Text,
              { style: styles.infoLabel },
              "Ngôn ngữ"
            ),
            h(
              Text,
              { style: styles.infoValue },
              detailBook.language
            )
          ),
          h(
            View,
            { style: styles.infoRow },
            h(
              Text,
              { style: styles.infoLabel },
              "Hạn mượn"
            ),
            h(
              Text,
              { style: styles.infoValue },
              detailBook.readOnlyOnSite
                ? "Chỉ đọc tại chỗ"
                : `${detailBook.loanDurationDays} ngày (sinh viên)`
            )
          )
        )
      ),

      h(
        View,
        { style: styles.detailFooter },
        detailBook.readOnlyOnSite
          ? h(
              View,
              {
                style: [
                  styles.tealActionBtn,
                  { backgroundColor: "#CBD5E1" },
                ],
              },
              h(
                Text,
                {
                  style: [
                    styles.tealActionBtnText,
                    { color: TEXT_MUTED },
                  ],
                },
                "Tài liệu chỉ đọc tại chỗ"
              )
            )
          : activeStock && activeStock.available > 0
          ? h(
              Pressable,
              {
                style: styles.tealActionBtn,
                onPress: () => {
                  setDetailBook(null);
                  setScannerState({
                    visible: true,
                    mode: "borrow",
                  });
                },
              },
              h(Ionicons, {
                name: "barcode-outline",
                size: 20,
                color: "#FFFFFF",
              }),
              h(
                Text,
                { style: styles.tealActionBtnText },
                `Quét mã mượn tại ${campusLabel}`
              )
            )
          : h(
              Pressable,
              {
                style: styles.tealActionBtn,
                disabled: reserveMutation.isPending,
                onPress: () =>
                  reserveMutation.mutate(
                    {
                      book: detailBook,
                      campusCode: selectedCampusCode,
                    },
                    {
                      onSuccess: () => {
                        setDetailBook(null);
                        setMainTab("my_books");
                        setSubTab("reservations");

                        Alert.alert(
                          "Thành công",
                          `Đã đặt trước tại ${campusLabel}.`
                        );
                      },
                      onError: (err: any) =>
                        Alert.alert(
                          "Thông báo",
                          err?.message ?? "Không thể đặt trước"
                        ),
                    }
                  ),
              },
              h(Ionicons, {
                name: "calendar-outline",
                size: 20,
                color: "#FFFFFF",
              }),
              h(
                Text,
                { style: styles.tealActionBtnText },
                reserveMutation.isPending
                  ? "Đang xử lý..."
                  : `Đặt trước tại ${campusLabel}`
              )
            )
      )
    );
  }

  return h(
    SafeAreaView,
    {
      style: styles.container,
      edges: ["top"],
    },

    h(
      View,
      { style: styles.appHeader },
      h(
        View,
        { style: styles.brandRow },
        h(Ionicons, {
          name: "book-outline",
          size: 24,
          color: TEAL,
        }),
        h(
          Text,
          { style: styles.brandTitle },
          "Thư viện"
        )
      ),
      h(
        View,
        { style: styles.headerIcons },
        h(
          Pressable,
          {
            onPress: () => setMainTab("search"),
            style: styles.iconHit,
          },
          h(Ionicons, {
            name: "search-outline",
            size: 21,
            color: TEXT_DARK,
          })
        ),
        h(
          Pressable,
          {
            onPress: () => router.push("/(tabs)/wallet"),
            style: styles.iconHit,
          },
          h(Ionicons, {
            name: "notifications-outline",
            size: 21,
            color: TEXT_DARK,
          })
        )
      )
    ),

    h(
      View,
      { style: styles.topTabs },
      h(
        Pressable,
        {
          style: [
            styles.topTabItem,
            mainTab === "search" && styles.topTabItemActive,
          ],
          onPress: () => setMainTab("search"),
        },
        h(
          Text,
          {
            style: [
              styles.topTabText,
              mainTab === "search" && styles.topTabTextActive,
            ],
          },
          "Tra cứu"
        )
      ),
      h(
        Pressable,
        {
          style: [
            styles.topTabItem,
            mainTab === "my_books" && styles.topTabItemActive,
          ],
          onPress: () => setMainTab("my_books"),
        },
        h(
          Text,
          {
            style: [
              styles.topTabText,
              mainTab === "my_books" && styles.topTabTextActive,
            ],
          },
          "Sách của tôi"
        )
      )
    ),

    mainTab === "search" &&
      h(
        ScrollView,
        {
          contentContainerStyle: styles.bodyScroll,
          keyboardShouldPersistTaps: "handled",
        },
        h(
          View,
          { style: styles.searchBarRow },
          h(
            View,
            { style: styles.searchBox },
            h(Ionicons, {
              name: "search-outline",
              size: 18,
              color: TEXT_MUTED,
            }),
            h(TextInput, {
              style: styles.searchInput,
              value: searchQuery,
              onChangeText: setSearchQuery,
              placeholder: "Tìm tên sách, tác giả, ISBN...",
              placeholderTextColor: TEXT_MUTED,
            }),
            h(
              Pressable,
              {
                onPress: () =>
                  setScannerState({
                    visible: true,
                    mode: "borrow",
                  }),
                style: styles.iconHit,
              },
              h(Ionicons, {
                name: "barcode-outline",
                size: 20,
                color: TEXT_DARK,
              })
            )
          ),
          h(
            Pressable,
            {
              style: styles.filterBtnSquare,
              onPress: () => setOnlyAvailable(!onlyAvailable),
            },
            h(Ionicons, {
              name: "funnel-outline",
              size: 18,
              color: TEXT_DARK,
            })
          )
        ),

        h(
          ScrollView,
          {
            horizontal: true,
            showsHorizontalScrollIndicator: false,
            contentContainerStyle: styles.chipList,
          },
          h(
            Pressable,
            {
              style: [
                styles.chipItem,
                onlyCs1 && styles.chipItemActive,
              ],
              onPress: () => setOnlyCs1(!onlyCs1),
            },
            h(View, {
              style: [
                styles.chipDot,
                {
                  backgroundColor: onlyCs1
                    ? TEAL
                    : TEXT_MUTED,
                },
              ],
            }),
            h(
              Text,
              {
                style: [
                  styles.chipLabel,
                  onlyCs1 && styles.chipLabelActive,
                ],
              },
              "Cơ sở 1"
            )
          ),
          h(
            Pressable,
            {
              style: [
                styles.chipItem,
                onlyAvailable && styles.chipItemActive,
              ],
              onPress: () =>
                setOnlyAvailable(!onlyAvailable),
            },
            h(
              Text,
              {
                style: [
                  styles.chipLabel,
                  onlyAvailable && styles.chipLabelActive,
                ],
              },
              "Còn sách"
            )
          ),
          h(
            Pressable,
            {
              style: [
                styles.chipItem,
                onlyPrinted && styles.chipItemActive,
              ],
              onPress: () => setOnlyPrinted(!onlyPrinted),
            },
            h(
              Text,
              {
                style: [
                  styles.chipLabel,
                  onlyPrinted && styles.chipLabelActive,
                ],
              },
              "Sách in"
            )
          ),
          h(
            Pressable,
            {
              style: styles.chipItem,
              onPress: () => setSearchQuery("Luận văn"),
            },
            h(
              Text,
              { style: styles.chipLabel },
              "Luận văn"
            )
          )
        ),

        h(
          View,
          { style: styles.sortRow },
          h(
            Text,
            { style: styles.countLabel },
            `${titlesList.length} kết quả`
          ),
          h(
            View,
            { style: styles.sortPicker },
            h(
              Text,
              { style: styles.sortText },
              "Liên quan"
            ),
            h(Ionicons, {
              name: "chevron-down",
              size: 14,
              color: TEXT_MUTED,
            })
          )
        ),

        titlesQuery.isLoading
          ? h(LoadingView)
          : titlesQuery.isError
          ? h(ErrorView, {
              message: "Lỗi tải danh sách",
              onRetry: () => titlesQuery.refetch(),
            })
          : titlesList.length === 0
          ? h(EmptyView, {
              title: "Không tìm thấy sách phù hợp",
            })
          : h(
              React.Fragment,
              null,
              ...titlesList.map((book) => {
                const cs1 = book.stocks.find(
                  (stock) => stock.campusCode === "CS1"
                );

                const cs2 = book.stocks.find(
                  (stock) => stock.campusCode === "CS2"
                );

                return h(
                  Pressable,
                  {
                    key: book.id,
                    style: styles.bookRowCard,
                    onPress: () => openBookDetail(book),
                  },
                  renderBookCover(
                    book.coverAuthorTop,
                    book.coverTitle,
                    book.coverTheme,
                    "md"
                  ),
                  h(
                    View,
                    { style: styles.bookRowInfo },
                    h(
                      Text,
                      {
                        style: styles.bookRowTitle,
                        numberOfLines: 2,
                      },
                      book.title
                    ),
                    h(
                      Text,
                      { style: styles.bookRowSub },
                      `${book.author} • ${book.publishYear}`
                    ),
                    book.readOnlyOnSite
                      ? h(
                          View,
                          { style: styles.dotStatusRow },
                          h(View, {
                            style: [
                              styles.statusDot,
                              { backgroundColor: WARNING },
                            ],
                          }),
                          h(
                            Text,
                            {
                              style: [
                                styles.dotStatusText,
                                { color: WARNING },
                              ],
                            },
                            "Chỉ đọc tại chỗ"
                          )
                        )
                      : h(
                          View,
                          { style: styles.dotStatusRow },
                          cs1 && cs1.available > 0
                            ? h(
                                React.Fragment,
                                null,
                                h(View, {
                                  style: [
                                    styles.statusDot,
                                    { backgroundColor: TEAL },
                                  ],
                                }),
                                h(
                                  Text,
                                  {
                                    style: [
                                      styles.dotStatusText,
                                      { color: TEAL },
                                    ],
                                  },
                                  `CS1 còn ${cs1.available}`
                                ),
                                cs2 && cs2.available > 0
                                  ? h(
                                      Text,
                                      {
                                        style: styles.dotStatusMuted,
                                      },
                                      ` • CS2 còn ${cs2.available}`
                                    )
                                  : null
                              )
                            : h(
                                React.Fragment,
                                null,
                                h(View, {
                                  style: [
                                    styles.statusDot,
                                    { backgroundColor: DANGER },
                                  ],
                                }),
                                h(
                                  Text,
                                  {
                                    style: [
                                      styles.dotStatusText,
                                      { color: DANGER },
                                    ],
                                  },
                                  "CS1 hết sách"
                                ),
                                h(
                                  Text,
                                  {
                                    style: styles.dotStatusMuted,
                                  },
                                  "  |  "
                                ),
                                h(View, {
                                  style: [
                                    styles.statusDot,
                                    { backgroundColor: TEAL },
                                  ],
                                }),
                                h(
                                  Text,
                                  {
                                    style: [
                                      styles.dotStatusText,
                                      { color: TEAL },
                                    ],
                                  },
                                  "Đặt trước được"
                                )
                              )
                        )
                  )
                );
              })
            )
      ),

    mainTab === "my_books" &&
      h(
        View,
        { style: styles.flex },
        h(
          View,
          { style: styles.subTabBar },
          (
            [
              { key: "loans", label: "Đang mượn" },
              { key: "reservations", label: "Đặt trước" },
              { key: "history", label: "Lịch sử" },
              { key: "favorites", label: "Yêu thích" },
            ] as const
          ).map((tab) => {
            const active = subTab === tab.key;

            return h(
              Pressable,
              {
                key: tab.key,
                style: [
                  styles.subTabBtn,
                  active && styles.subTabBtnActive,
                ],
                onPress: () => setSubTab(tab.key),
              },
              h(
                Text,
                {
                  style: [
                    styles.subTabText,
                    active && styles.subTabTextActive,
                  ],
                },
                tab.label
              )
            );
          })
        ),

        subTab === "loans" &&
          h(
            ScrollView,
            { contentContainerStyle: styles.bodyScroll },
            h(
              Pressable,
              {
                style: styles.tealActionBtn,
                onPress: () =>
                  setScannerState({
                    visible: true,
                    mode: "borrow",
                  }),
              },
              h(Ionicons, {
                name: "barcode-outline",
                size: 20,
                color: "#FFFFFF",
              }),
              h(
                Text,
                { style: styles.tealActionBtnText },
                "Quét mã mượn sách"
              )
            ),
            h(
              Text,
              { style: styles.sectionHeading },
              `${loansList.length} sách đang mượn`
            ),
            loansQuery.isLoading
              ? h(LoadingView)
              : loansList.length === 0
              ? h(EmptyView, {
                  title: "Bạn chưa mượn cuốn sách nào",
                })
              : h(
                  React.Fragment,
                  null,
                  ...loansList.map((loan) => {
                    const isOverdue =
                      loan.status === "OVERDUE" ||
                      loan.daysLeft < 0;

                    const canRenew =
                      !isOverdue &&
                      loan.renewCount < loan.maxRenewals;

                    return h(
                      View,
                      {
                        key: loan.id,
                        style: styles.myBookCard,
                      },
                      h(
                        View,
                        { style: styles.myBookTop },
                        renderBookCover(
                          loan.coverAuthorTop,
                          loan.coverTitle,
                          loan.coverTheme,
                          "md"
                        ),
                        h(
                          View,
                          { style: styles.bookRowInfo },
                          h(
                            Text,
                            { style: styles.bookRowTitle },
                            loan.bookTitle
                          ),
                          h(
                            View,
                            { style: styles.inlineMeta },
                            h(Ionicons, {
                              name: "locate-outline",
                              size: 13,
                              color: TEAL,
                            }),
                            h(
                              Text,
                              { style: styles.bookRowSub },
                              loan.campusName
                            )
                          ),
                          h(
                            View,
                            { style: styles.inlineMeta },
                            h(Ionicons, {
                              name: "calendar-outline",
                              size: 13,
                              color: TEXT_MUTED,
                            }),
                            h(
                              Text,
                              { style: styles.bookRowSub },
                              `Hạn trả: ${loan.dueDate}`
                            ),
                            !isOverdue
                              ? h(
                                  Text,
                                  {
                                    style: [
                                      styles.daysTagText,
                                      { color: TEAL },
                                    ],
                                  },
                                  ` | Còn ${loan.daysLeft} ngày`
                                )
                              : null
                          ),
                          isOverdue
                            ? h(
                                Text,
                                { style: styles.overdueLine },
                                `Quá hạn ${Math.abs(loan.daysLeft)} ngày`
                              )
                            : h(
                                Text,
                                { style: styles.bookRowSub },
                                `Đã gia hạn ${loan.renewCount} lần`
                              )
                        )
                      ),
                      h(
                        View,
                        { style: styles.cardBtnPair },
                        h(
                          Pressable,
                          {
                            style: [
                              styles.btnOutlineTeal,
                              !canRenew && styles.btnDisabled,
                            ],
                            disabled:
                              !canRenew || renewMutation.isPending,
                            onPress: () =>
                              renewMutation.mutate(loan.id, {
                                onSuccess: () =>
                                  Alert.alert(
                                    "Thành công",
                                    "Đã gia hạn thêm 15 ngày."
                                  ),
                              }),
                          },
                          h(Ionicons, {
                            name: "refresh-outline",
                            size: 15,
                            color: canRenew ? TEAL : TEXT_MUTED,
                          }),
                          h(
                            Text,
                            {
                              style: [
                                styles.btnOutlineTealText,
                                !canRenew && {
                                  color: TEXT_MUTED,
                                },
                              ],
                            },
                            "Gia hạn"
                          )
                        ),
                        h(
                          Pressable,
                          {
                            style: styles.btnSolidTeal,
                            disabled: returnMutation.isPending,
                            onPress: () =>
                              setScannerState({
                                visible: true,
                                mode: "return",
                                loan,
                              }),
                          },
                          h(Ionicons, {
                            name: "barcode-outline",
                            size: 15,
                            color: "#FFFFFF",
                          }),
                          h(
                            Text,
                            { style: styles.btnSolidTealText },
                            "Trả sách"
                          )
                        )
                      )
                    );
                  })
                )
          ),

        subTab === "reservations" &&
          h(
            ScrollView,
            { contentContainerStyle: styles.bodyScroll },
            h(
              View,
              { style: styles.infoNoticeBar },
              h(Ionicons, {
                name: "information-circle-outline",
                size: 18,
                color: TEAL,
              }),
              h(
                Text,
                { style: styles.infoNoticeText },
                "Theo dõi hàng chờ và thời gian nhận sách."
              )
            ),
            h(
              Text,
              { style: styles.sectionHeading },
              `${reservationsList.length} phiếu đặt trước`
            ),
            reservationsQuery.isLoading
              ? h(LoadingView)
              : reservationsList.length === 0
              ? h(EmptyView, {
                  title: "Chưa có phiếu đặt trước nào",
                })
              : h(
                  React.Fragment,
                  null,
                  ...reservationsList.map((res) => {
                    const isReady = res.status === "READY";

                    const matchingBook = MOCK_TITLES.find(
                      (book) => book.id === res.titleId
                    );

                    return h(
                      View,
                      {
                        key: res.id,
                        style: styles.myBookCard,
                      },
                      h(
                        View,
                        { style: styles.myBookTop },
                        renderBookCover(
                          res.coverAuthorTop,
                          res.coverTitle,
                          res.coverTheme,
                          "md"
                        ),
                        h(
                          View,
                          { style: styles.bookRowInfo },
                          h(
                            Text,
                            { style: styles.bookRowTitle },
                            res.bookTitle
                          ),
                          h(
                            View,
                            { style: styles.inlineMeta },
                            h(Ionicons, {
                              name: "locate-outline",
                              size: 13,
                              color: TEAL,
                            }),
                            h(
                              Text,
                              { style: styles.bookRowSub },
                              res.campusName
                            )
                          ),
                          h(
                            View,
                            { style: styles.dotStatusRow },
                            h(View, {
                              style: [
                                styles.statusDot,
                                {
                                  backgroundColor: isReady
                                    ? SUCCESS
                                    : WARNING,
                                },
                              ],
                            }),
                            h(
                              Text,
                              {
                                style: [
                                  styles.dotStatusText,
                                  {
                                    color: isReady
                                      ? SUCCESS
                                      : WARNING,
                                  },
                                ],
                              },
                              isReady
                                ? "Sẵn sàng nhận"
                                : "Đang chờ"
                            )
                          ),
                          isReady && res.pickupDeadline
                            ? h(
                                View,
                                { style: styles.inlineMeta },
                                h(Ionicons, {
                                  name: "calendar-outline",
                                  size: 13,
                                  color: TEXT_MUTED,
                                }),
                                h(
                                  Text,
                                  { style: styles.bookRowSub },
                                  `Nhận trước: ${res.pickupDeadline}`
                                )
                              )
                            : res.queuePosition
                            ? h(
                                Text,
                                { style: styles.bookRowSub },
                                `Vị trí trong hàng chờ: ${res.queuePosition}`
                              )
                            : null,
                          h(
                            View,
                            { style: styles.inlineMeta },
                            h(Ionicons, {
                              name: "calendar-outline",
                              size: 13,
                              color: TEXT_MUTED,
                            }),
                            h(
                              Text,
                              { style: styles.bookRowSub },
                              `Đặt ngày ${res.createdAt}`
                            )
                          ),
                          h(
                            View,
                            { style: styles.resActionRow },
                            h(
                              Pressable,
                              {
                                onPress: () => {
                                  if (matchingBook) {
                                    openBookDetail(matchingBook);
                                  }
                                },
                              },
                              h(
                                Text,
                                { style: styles.linkTealText },
                                "Xem chi tiết"
                              )
                            ),
                            h(
                              Pressable,
                              {
                                style: styles.btnCancelRed,
                                disabled:
                                  cancelResMutation.isPending,
                                onPress: () =>
                                  cancelResMutation.mutate(
                                    res.id,
                                    {
                                      onSuccess: () =>
                                        Alert.alert(
                                          "Đã hủy",
                                          "Đã hủy phiếu đặt trước."
                                        ),
                                    }
                                  ),
                              },
                              h(
                                Text,
                                {
                                  style: styles.btnCancelRedText,
                                },
                                "Hủy đặt trước"
                              )
                            )
                          )
                        )
                      )
                    );
                  })
                )
          ),

        subTab === "history" &&
          h(
            ScrollView,
            { contentContainerStyle: styles.bodyScroll },
            h(
              View,
              { style: styles.subHeaderRow },
              h(
                Text,
                { style: styles.sectionHeading },
                "Lịch sử mượn sách"
              ),
              h(
                View,
                { style: styles.filterPillSmall },
                h(Ionicons, {
                  name: "calendar-outline",
                  size: 13,
                  color: TEXT_DARK,
                }),
                h(
                  Text,
                  { style: styles.filterPillSmallText },
                  "Tất cả thời gian"
                ),
                h(Ionicons, {
                  name: "chevron-down",
                  size: 13,
                  color: TEXT_MUTED,
                })
              )
            ),
            ...MOCK_HISTORY.map((item) => {
              const matchingBook = MOCK_TITLES.find(
                (book) => book.id === item.titleId
              );

              return h(
                Pressable,
                {
                  key: item.id,
                  style: styles.historyCard,
                  onPress: () => {
                    if (matchingBook) {
                      openBookDetail(matchingBook);
                    }
                  },
                },
                renderBookCover(
                  item.coverAuthorTop,
                  item.coverTitle,
                  item.coverTheme,
                  "md"
                ),
                h(
                  View,
                  { style: styles.bookRowInfo },
                  h(
                    Text,
                    { style: styles.bookRowTitle },
                    item.bookTitle
                  ),
                  h(
                    View,
                    { style: styles.inlineMeta },
                    h(Ionicons, {
                      name: "locate-outline",
                      size: 13,
                      color: TEAL,
                    }),
                    h(
                      Text,
                      { style: styles.bookRowSub },
                      item.campusName
                    )
                  ),
                  h(
                    View,
                    { style: styles.inlineMeta },
                    h(Ionicons, {
                      name: "calendar-outline",
                      size: 13,
                      color: TEXT_MUTED,
                    }),
                    h(
                      Text,
                      { style: styles.bookRowSub },
                      `Mượn: ${item.borrowedAt}`
                    )
                  ),
                  h(
                    View,
                    { style: styles.inlineMeta },
                    h(Ionicons, {
                      name: "calendar-outline",
                      size: 13,
                      color: TEXT_MUTED,
                    }),
                    h(
                      Text,
                      { style: styles.bookRowSub },
                      `Trả: ${item.returnedAt}`
                    )
                  ),
                  h(
                    View,
                    { style: styles.returnedBadge },
                    h(
                      Text,
                      { style: styles.returnedBadgeText },
                      "✓  Đã trả"
                    )
                  )
                ),
                h(Ionicons, {
                  name: "chevron-forward",
                  size: 18,
                  color: TEXT_MUTED,
                })
              );
            })
          ),

        subTab === "favorites" &&
          h(
            ScrollView,
            { contentContainerStyle: styles.bodyScroll },
            h(
              View,
              { style: styles.subHeaderRow },
              h(
                View,
                null,
                h(
                  Text,
                  { style: styles.sectionHeading },
                  "Sách yêu thích"
                ),
                h(
                  Text,
                  { style: styles.bookRowSub },
                  `${favoriteBooks.length} đầu sách`
                )
              ),
              h(
                View,
                { style: styles.sortPicker },
                h(
                  Text,
                  { style: styles.sortText },
                  "Mới lưu nhất"
                ),
                h(Ionicons, {
                  name: "chevron-down",
                  size: 14,
                  color: TEXT_MUTED,
                })
              )
            ),
            favoriteBooks.length === 0
              ? h(EmptyView, {
                  title: "Chưa có sách yêu thích nào",
                })
              : h(
                  View,
                  { style: styles.favGrid },
                  ...favoriteBooks.map((book) => {
                    const cs1 = book.stocks.find(
                      (stock) => stock.campusCode === "CS1"
                    );

                    const cs2 = book.stocks.find(
                      (stock) => stock.campusCode === "CS2"
                    );

                    const isOut =
                      cs1 &&
                      cs1.total > 0 &&
                      cs1.available === 0;

                    const stockLabel = isOut
                      ? "CS1 hết sách"
                      : cs1 && cs1.available > 0
                      ? `CS1 còn ${cs1.available}`
                      : cs2 && cs2.available > 0
                      ? `CS2 còn ${cs2.available}`
                      : "Còn sách";

                    return h(
                      Pressable,
                      {
                        key: book.id,
                        style: styles.favCard,
                        onPress: () => openBookDetail(book),
                      },
                      h(
                        View,
                        { style: styles.favCoverWrap },
                        renderBookCover(
                          book.coverAuthorTop,
                          book.coverTitle,
                          book.coverTheme,
                          "lg"
                        ),
                        h(
                          Pressable,
                          {
                            style: styles.favHeartCircle,
                            onPress: () =>
                              toggleFavorite(book.id),
                          },
                          h(Ionicons, {
                            name: "heart",
                            size: 15,
                            color: DANGER,
                          })
                        )
                      ),
                      h(
                        Text,
                        {
                          style: styles.favTitle,
                          numberOfLines: 2,
                        },
                        book.title
                      ),
                      h(
                        View,
                        { style: styles.inlineMeta },
                        h(Ionicons, {
                          name: "locate-outline",
                          size: 13,
                          color: isOut ? DANGER : TEAL,
                        }),
                        h(
                          Text,
                          {
                            style: [
                              styles.dotStatusText,
                              {
                                color: isOut ? DANGER : TEAL,
                              },
                            ],
                          },
                          stockLabel
                        )
                      )
                    );
                  })
                )
          )
      ),

    h(BarcodeScannerModal, {
      visible: scannerState.visible,
      mode: scannerState.mode,
      expectedBarcode: scannerState.loan?.barcode,
      isSubmitting:
        borrowMutation.isPending || returnMutation.isPending,
      onClose: () =>
        setScannerState({
          visible: false,
          mode: "borrow",
        }),
      onConfirmCode: handleConfirmBarcode,
    })
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: BG_PAGE,
  },
  flex: {
    flex: 1,
  },
  iconHit: {
    padding: 4,
  },
  appHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: "#FFFFFF",
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  brandTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: TEXT_DARK,
  },
  headerIcons: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  topTabs: {
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: BORDER_COLOR,
  },
  topTabItem: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 2.5,
    borderBottomColor: "transparent",
  },
  topTabItemActive: {
    borderBottomColor: TEAL,
  },
  topTabText: {
    fontSize: fontSize.md,
    fontWeight: "600",
    color: TEXT_MUTED,
  },
  topTabTextActive: {
    color: TEAL,
    fontWeight: "700",
  },
  bodyScroll: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: 40,
  },
  searchBarRow: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
  },
  searchBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: BORDER_COLOR,
    paddingHorizontal: spacing.sm + 4,
    height: 44,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: fontSize.sm,
    color: TEXT_DARK,
  },
  filterBtnSquare: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: BORDER_COLOR,
    alignItems: "center",
    justifyContent: "center",
  },
  chipList: {
    gap: spacing.sm,
  },
  chipItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: BORDER_COLOR,
  },
  chipItemActive: {
    backgroundColor: TEAL_LIGHT,
    borderColor: TEAL,
  },
  chipDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  chipLabel: {
    fontSize: fontSize.xs,
    fontWeight: "600",
    color: TEXT_DARK,
  },
  chipLabelActive: {
    color: TEAL,
    fontWeight: "700",
  },
  sortRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  countLabel: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: TEXT_MUTED,
  },
  sortPicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  sortText: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: TEXT_DARK,
  },
  coverSm: {
    width: 56,
    height: 76,
    borderRadius: radius.sm,
    padding: 6,
    overflow: "hidden",
  },
  coverMd: {
    width: 72,
    height: 98,
    borderRadius: radius.sm,
    padding: 8,
    justifyContent: "space-between",
    overflow: "hidden",
    borderWidth: 1,
    borderColor: BORDER_COLOR,
  },
  coverLg: {
    width: "100%",
    height: 150,
    borderRadius: radius.md,
    padding: 12,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  coverAuthor: {
    fontSize: 7,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  coverTitle: {
    fontSize: 11,
    fontWeight: "800",
    lineHeight: 14,
  },
  coverTitleLg: {
    fontSize: 15,
    fontWeight: "800",
    lineHeight: 20,
  },
  coverDecorCircle: {
    position: "absolute",
    right: -12,
    bottom: -12,
    width: 46,
    height: 46,
    borderRadius: 23,
  },
  bookRowCard: {
    flexDirection: "row",
    backgroundColor: "#FFFFFF",
    borderRadius: radius.lg,
    padding: spacing.sm + 4,
    borderWidth: 1,
    borderColor: BORDER_COLOR,
    gap: spacing.md,
    alignItems: "center",
  },
  bookRowInfo: {
    flex: 1,
    gap: 4,
  },
  bookRowTitle: {
    fontSize: fontSize.md,
    fontWeight: "700",
    color: TEXT_DARK,
  },
  bookRowSub: {
    fontSize: fontSize.xs,
    color: TEXT_MUTED,
  },
  dotStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  dotStatusText: {
    fontSize: fontSize.xs,
    fontWeight: "700",
  },
  dotStatusMuted: {
    fontSize: fontSize.xs,
    color: TEXT_MUTED,
  },
  subTabBar: {
    flexDirection: "row",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    gap: 6,
    backgroundColor: "#FFFFFF",
    borderBottomWidth: 1,
    borderBottomColor: BORDER_COLOR,
  },
  subTabBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: radius.sm,
    alignItems: "center",
    backgroundColor: "#F1F5F3",
  },
  subTabBtnActive: {
    backgroundColor: TEAL_MINT,
  },
  subTabText: {
    fontSize: fontSize.xs,
    fontWeight: "600",
    color: TEXT_MUTED,
  },
  subTabTextActive: {
    color: TEAL_DARK,
    fontWeight: "700",
  },
  tealActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: TEAL,
    height: 46,
    borderRadius: radius.md,
  },
  tealActionBtnText: {
    color: "#FFFFFF",
    fontSize: fontSize.md,
    fontWeight: "700",
  },
  sectionHeading: {
    fontSize: fontSize.lg,
    fontWeight: "800",
    color: TEXT_DARK,
  },
  myBookCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: BORDER_COLOR,
    gap: spacing.md,
  },
  myBookTop: {
    flexDirection: "row",
    gap: spacing.md,
  },
  inlineMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  daysTagText: {
    fontSize: fontSize.xs,
    fontWeight: "700",
  },
  overdueLine: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: DANGER,
  },
  cardBtnPair: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  btnOutlineTeal: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 38,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: TEAL,
    backgroundColor: "#FFFFFF",
  },
  btnOutlineTealText: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: TEAL,
  },
  btnSolidTeal: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    height: 38,
    borderRadius: radius.sm,
    backgroundColor: TEAL,
  },
  btnSolidTealText: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: "#FFFFFF",
  },
  btnDisabled: {
    borderColor: "#CBD5E1",
    opacity: 0.6,
  },
  infoNoticeBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: TEAL_LIGHT,
    padding: spacing.sm + 4,
    borderRadius: radius.md,
  },
  infoNoticeText: {
    fontSize: fontSize.xs,
    color: TEAL_DARK,
    fontWeight: "600",
    flex: 1,
  },
  resActionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 6,
  },
  linkTealText: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: TEAL,
  },
  btnCancelRed: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: "#FCA5A5",
    backgroundColor: "#FEF2F2",
  },
  btnCancelRedText: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: DANGER,
  },
  subHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  filterPillSmall: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: BORDER_COLOR,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  filterPillSmallText: {
    fontSize: fontSize.xs,
    fontWeight: "600",
    color: TEXT_DARK,
  },
  historyCard: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: BORDER_COLOR,
    gap: spacing.md,
  },
  returnedBadge: {
    alignSelf: "flex-start",
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.sm,
    marginTop: 2,
  },
  returnedBadgeText: {
    fontSize: 11,
    fontWeight: "700",
    color: SUCCESS,
  },
  favGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  favCard: {
    width: "47.5%",
    gap: 6,
  },
  favCoverWrap: {
    position: "relative",
  },
  favHeartCircle: {
    position: "absolute",
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  favTitle: {
    fontSize: fontSize.sm,
    fontWeight: "700",
    color: TEXT_DARK,
  },
  detailNav: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: "#FFFFFF",
  },
  detailNavLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  detailNavTitle: {
    fontSize: fontSize.lg,
    fontWeight: "700",
    color: TEXT_DARK,
  },
  detailScroll: {
    paddingBottom: 100,
    gap: spacing.md,
  },
  detailHeroBanner: {
    flexDirection: "row",
    backgroundColor: "#E4EFEA",
    padding: spacing.md,
    gap: spacing.md,
    alignItems: "center",
  },
  detailHeroInfo: {
    flex: 1,
    gap: 6,
  },
  detailMainTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: TEXT_DARK,
  },
  detailAuthorText: {
    fontSize: fontSize.sm,
    color: TEXT_MUTED,
  },
  detailTagLine: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: TEAL_DARK,
    marginTop: 4,
  },
  detailSection: {
    backgroundColor: "#FFFFFF",
    marginHorizontal: spacing.md,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: BORDER_COLOR,
    gap: spacing.sm,
  },
  campusRadioRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: spacing.sm,
  },
  borderTop: {
    borderTopWidth: 1,
    borderTopColor: BORDER_COLOR,
  },
  campusLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  campusNameText: {
    fontSize: fontSize.sm,
    fontWeight: "700",
    color: TEXT_DARK,
  },
  shelfPipe: {
    color: "#CBD5E1",
  },
  shelfText: {
    fontSize: fontSize.sm,
    color: TEXT_MUTED,
  },
  stockNoneText: {
    fontSize: fontSize.xs,
    color: TEXT_MUTED,
    fontWeight: "600",
  },
  stockAvailBadge: {
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.sm,
  },
  stockAvailText: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: SUCCESS,
  },
  stockOutRight: {
    alignItems: "flex-end",
  },
  stockOutTitle: {
    fontSize: fontSize.xs,
    fontWeight: "700",
    color: DANGER,
  },
  stockOutSub: {
    fontSize: 11,
    color: TEXT_MUTED,
  },
  infoRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 6,
  },
  infoLabel: {
    fontSize: fontSize.sm,
    color: TEXT_MUTED,
  },
  infoValue: {
    fontSize: fontSize.sm,
    fontWeight: "600",
    color: TEXT_DARK,
  },
  detailFooter: {
    padding: spacing.md,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: BORDER_COLOR,
  },
});