import Ionicons from "@expo/vector-icons/Ionicons";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import QrPassCard from "../../../../03-vi-tai-khoan/auth/components/QrPassCard";
import type { Book } from "../../../../01-thu-vien/types/book";
import type { HomeData } from "../hooks/useHomeData";
import { palette } from "../theme";
import { quotaLabel } from "./ActivitySummary";
import { Action, Skeleton } from "./Motion";

const titles = {
    qr: "Mã QR thư viện",
    scan: "Quét sách",
    payment: "Thanh toán",
    activity: "Hoạt động của bạn",
    notifications: "Thông báo",
};

export type Sheet = keyof typeof titles | Book;

type Props = Pick<HomeData, "loans" | "quota"> & {
    sheet: Sheet;
    active: boolean;
    close: () => void;
    refresh: () => void;
    refreshing: boolean;
    openLibrary: () => void;
};

function LoanList({ loans, reminders }: Pick<Props, "loans"> & { reminders: boolean }) {
    if (loans.isPending) return <Skeleton style={{ height: 80 }} />;
    if (loans.isError) return (
        <Action label="Thử lại" onPress={() => void loans.refetch()} style={styles.button}>
            <Text style={styles.cta}>Không tải được sách mượn. Thử lại</Text>
        </Action>
    );
    const { open, upcoming } = loans.data;
    const items = reminders ? [...open.filter(item => item.overdue), ...upcoming] : open;

    return (
        <>
            <Text style={styles.body}>{reminders ? "Nhắc hạn trả trong 3 ngày tới và sách quá hạn" : "Sách đang mượn"}</Text>
            {items.length === 0 && (
                <Text style={styles.body}>{reminders ? "Chưa có lời nhắc." : "Bạn chưa mượn sách."}</Text>
            )}
            {items.map(loan => (
                <View key={loan.id} style={styles.entry}>
                    <Text style={styles.name}>{loan.title_name}</Text>
                    <Text style={{ color: loan.overdue ? palette.error : palette.teal }}>
                        {loan.overdue ? "Quá hạn" : "Hạn trả"} · {loan.due_date.split("-").reverse().join("/")}
                    </Text>
                </View>
            ))}
        </>
    );
}

export default function HomeSheet({ sheet, active, close, openLibrary, loans, quota, refresh, refreshing }: Props) {
    const insets = useSafeAreaInsets();
    return (
        <Modal transparent onRequestClose={close} visible>
            <View style={[styles.backdrop, { paddingTop: insets.top + 16 }]}>
                <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
                <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
                    <View style={styles.heading}>
                        <Text style={styles.title} accessibilityRole="header">
                            {typeof sheet === "string" ? titles[sheet] : "Thông tin sách"}
                        </Text>
                        <Action label="Đóng" onPress={close} style={styles.close}>
                            <Ionicons name="close" size={24} color={palette.ink} />
                        </Action>
                    </View>
                    <ScrollView contentContainerStyle={styles.content}>
                        {sheet === "qr" && <QrPassCard accountActive={active} />}
                        {sheet === "payment" && (
                            <Text style={styles.body}>Tính năng thanh toán qua Ví chưa khả dụng trong phiên bản này.</Text>
                        )}
                        {sheet === "scan" && (
                            <Text style={styles.body}>Thư viện chưa hỗ trợ quét mã vạch. Bạn có thể tìm theo tên sách hoặc tác giả.</Text>
                        )}
                        {(sheet === "activity" || sheet === "notifications") && (
                            <LoanList loans={loans} reminders={sheet === "notifications"} />
                        )}
                        {sheet === "activity" && (
                            <>
                                <Text style={styles.name}>
                                    In miễn phí · {quota.isPending ? "Đang tải…" : quota.isError ? "Lỗi tải hạn mức" : quotaLabel(quota)}
                                </Text>
                                <Action label="Làm mới" style={styles.button} onPress={refresh}>
                                    <Text style={styles.cta}>{refreshing ? "Đang làm mới…" : "Làm mới"}</Text>
                                </Action>
                            </>
                        )}
                        {typeof sheet === "object" && (
                            <>
                                <Text style={styles.name}>{sheet.name}</Text>
                                {sheet.authors && <Text style={styles.body}>{sheet.authors}</Text>}
                                {sheet.subject && <Text style={styles.body}>{sheet.subject}</Text>}
                                {sheet.publisher && <Text style={styles.body}>{[sheet.publisher, sheet.pub_year].filter(Boolean).join(" · ")}</Text>}
                                {sheet.isbn && <Text style={styles.body}>ISBN {sheet.isbn}</Text>}
                                <Text style={styles.name}>Còn {sheet.available_copies} / {sheet.total_copies} cuốn</Text>
                            </>
                        )}
                        {(typeof sheet === "object" || sheet === "scan") && (
                            <Action label="Mở thư viện" style={styles.button} onPress={openLibrary}>
                                <Text style={styles.cta}>Mở thư viện</Text>
                            </Action>
                        )}
                    </ScrollView>
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "#07231F60", alignItems: "center", justifyContent: "flex-end" },
    sheet: { width: "100%", maxWidth: 560, maxHeight: "95%", backgroundColor: palette.background, borderTopLeftRadius: 25, borderTopRightRadius: 25 },
    heading: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 10 },
    title: { color: palette.ink, fontSize: 21, fontWeight: "700", flex: 1 },
    close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    content: { paddingHorizontal: 20, paddingBottom: 16, gap: 12 },
    body: { color: palette.textSecondary, lineHeight: 22, fontSize: 15 },
    name: { color: palette.ink, fontSize: 17, fontWeight: "700" },
    entry: { paddingVertical: 10, gap: 6, borderBottomWidth: 1, borderBottomColor: palette.border },
    button: { padding: 14, alignItems: "center", borderRadius: 22, backgroundColor: palette.teal },
    cta: { color: palette.surface, fontWeight: "600" },
});
