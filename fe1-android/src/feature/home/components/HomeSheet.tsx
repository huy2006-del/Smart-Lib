import Ionicons from "@expo/vector-icons/Ionicons";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { radius, spacing } from "@/shared/theme";
import QrPassCard from "../../../../03-vi-tai-khoan/auth/components/QrPassCard";
import type { Book } from "../../../../01-thu-vien/types/book";
import { reminderDays, type HomeData } from "../hooks/useHomeData";
import { palette, sectionHeading } from "../theme";
import { quotaDisplay } from "./ActivitySummary";
import { Action, Skeleton } from "./Motion";

const titles = {
    qr: "Mã QR thư viện",
    activity: "Hoạt động của bạn",
    reminders: "Nhắc hạn trả sách",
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
    if (!loans) return (
        <Text style={styles.body}>
            Chưa có dữ liệu mượn sách mẫu để hiển thị.
        </Text>
    );
    if (loans.isPaused) return <Text style={styles.body}>Mất kết nối. Đang chờ kết nối lại.</Text>;
    if (loans.isPending) return <Skeleton style={{ height: 80 }} />;
    if (loans.isError) return (
        <Action label="Thử lại" onPress={() => void loans.refetch({ cancelRefetch: false })} style={styles.button}>
            <Text style={styles.cta}>Không tải được sách mượn. Thử lại</Text>
        </Action>
    );
    const { open, upcoming, overdue } = loans.data;
    const items = reminders ? [...overdue, ...upcoming] : open;
    const upcomingIds = new Set(upcoming.map(item => item.id));

    return (
        <>
            <Text style={styles.body}>{reminders ? `Nhắc hạn trả trong ${reminderDays} ngày tới và sách quá hạn` : "Sách đang mượn"}</Text>
            {items.length === 0 && (
                <Text style={styles.body}>{reminders ? "Chưa có lời nhắc." : "Bạn chưa mượn sách."}</Text>
            )}
            {items.map(loan => (
                <View key={loan.id} style={styles.entry}>
                    <Text style={styles.name}>{loan.title_name}</Text>
                    <Text style={{ color: loan.overdue ? palette.error : palette.teal }}>
                        {loan.overdue ? "Quá hạn" : upcomingIds.has(loan.id) ? "Sắp đến hạn" : "Hạn trả"}
                        {" · "}{loan.due_date.slice(0, 10).split("-").reverse().join("/")}
                    </Text>
                </View>
            ))}
        </>
    );
}

export default function HomeSheet({ sheet, active, close, openLibrary, loans, quota, refresh, refreshing }: Props) {
    return (
        <Modal transparent onRequestClose={close} visible>
            <SafeAreaView edges={["top", "left", "right"]} style={styles.backdrop}>
                <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
                <SafeAreaView edges={["bottom"]} style={styles.sheet}>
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
                        {(sheet === "activity" || sheet === "reminders") && (
                            <LoanList loans={loans} reminders={sheet === "reminders"} />
                        )}
                        {sheet === "activity" && (
                            <>
                                <Text style={styles.name}>
                                    In miễn phí · {quotaDisplay(quota).label}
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
                                <Action label="Mở thư viện" style={styles.button} onPress={openLibrary}>
                                    <Text style={styles.cta}>Mở thư viện</Text>
                                </Action>
                            </>
                        )}
                    </ScrollView>
                </SafeAreaView>
            </SafeAreaView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "#07231F60", alignItems: "center", justifyContent: "flex-end" },
    sheet: { width: "100%", maxWidth: 560, maxHeight: "95%", paddingBottom: spacing.md, backgroundColor: palette.background, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
    heading: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 10 },
    title: { ...sectionHeading, flex: 1 },
    close: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
    content: { paddingHorizontal: 20, paddingBottom: 16, gap: 12 },
    body: { color: palette.textSecondary, lineHeight: 22, fontSize: 15 },
    name: { color: palette.ink, fontSize: 17, fontWeight: "700" },
    entry: { paddingVertical: 10, gap: 6, borderBottomWidth: 1, borderBottomColor: palette.border },
    button: { padding: 14, alignItems: "center", borderRadius: radius.full, backgroundColor: palette.teal },
    cta: { color: palette.surface, fontWeight: "600" },
});
