import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { fontSize, radius, spacing } from "@/shared/theme";
import type { HomeData } from "../hooks/useHomeData";
import { contentInset, palette, sectionHeading } from "../theme";
import { Action, Skeleton } from "./Motion";

type Props = Pick<HomeData, "loans" | "quota"> & { onDetails: () => void; compact: boolean };

export function quotaDisplay(quota: HomeData["quota"]) {
    if (quota.isPaused) return { label: "Mất kết nối", retry: false };
    if (quota.isPending) return { label: "Đang tải…", retry: false };
    if (quota.isError) return { label: "Lỗi tải hạn mức", retry: true };
    const data = quota.data;
    if (data?.eligible === false) return { label: "Không áp dụng", retry: false };
    if (data?.eligible !== true || !Number.isInteger(data.remaining) || data.remaining < 0) {
        return { label: "Thiếu dữ liệu", retry: true };
    }
    return { label: `${data.remaining} tờ`, retry: false };
}

export default function ActivitySummary({ loans, quota, compact, onDetails }: Props) {
    const router = useRouter();
    const count = loans?.data?.open.length ?? 0;
    const due = loans?.data?.upcoming.length ?? 0;
    const overdue = loans?.data?.overdue.length ?? 0;
    const title = !loans ? "Sách đang mượn" : count ? `${count} sách đang mượn` : "Chưa mượn sách";
    const subtitle = !loans ? "Chưa có dữ liệu mẫu"
        : due > 0 ? `${due} sách sắp đến hạn`
        : count > 0 && !overdue ? "Chưa có sách sắp đến hạn" : "";
    const overdueLabel = overdue > 0 ? `${overdue} sách quá hạn` : "";
    const loanError = loans?.isError || loans?.isPaused;
    const print = quotaDisplay(quota);

    return (
        <View style={styles.section}>
            <View style={styles.heading}>
                <Text accessibilityRole="header" style={styles.title}>Hoạt động của bạn</Text>
                <Action label="Xem tất cả hoạt động" onPress={onDetails} style={styles.more}>
                    <Text style={styles.link}>Xem tất cả</Text>
                    <Ionicons name="arrow-forward" color={palette.teal} size={16} />
                </Action>
            </View>
            <View style={[styles.row, compact && styles.stack]}>
                {loans?.isPending && !loans.isPaused ? <Skeleton style={[styles.books, styles.loading]} /> : (
                    <Action style={[styles.card, styles.books, compact && styles.fullRow]}
                        label={loanError ? "Thử lại tải sách đang mượn" : [title, subtitle, overdueLabel].filter(Boolean).join(". ")}
                        onPress={loanError ? () => void loans.refetch({ cancelRefetch: false }) : onDetails}>
                        <View style={styles.icon}>
                            <Ionicons name="book-outline" size={24} color={palette.teal} />
                        </View>
                        <View style={styles.copy}>
                            <Text style={styles.value}>{loans?.isPaused ? "Mất kết nối" : loanError ? "Lỗi tải sách" : title}</Text>
                            {(loanError || !!subtitle) && <Text style={styles.caption}>{loanError ? "Thử lại" : subtitle}</Text>}
                            {!loanError && overdue > 0 && <Text style={styles.overdue}>{overdueLabel}</Text>}
                        </View>
                        <Ionicons name={loanError ? "refresh" : "arrow-forward"} size={16} color={palette.ink} />
                    </Action>
                )}
                {quota.isPending && !quota.isPaused ? <Skeleton style={[styles.print, styles.loading]} /> : (
                    <Action style={[styles.card, styles.print, compact && styles.fullRow]}
                        label={print.retry ? "Thử lại tải hạn mức in" : "In miễn phí. " + print.label}
                        onPress={print.retry ? () => void quota.refetch({ cancelRefetch: false }) : () => router.navigate("/printing")}>
                        <Ionicons name="print-outline" color={palette.teal} size={24} />
                        <View style={styles.copy}>
                            <Text style={styles.value}>{print.label}</Text>
                            <Text style={styles.caption}>{print.retry ? "Thử lại" : "In miễn phí"}</Text>
                        </View>
                    </Action>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    section: { paddingHorizontal: contentInset },
    heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", marginBottom: 2 },
    title: { ...sectionHeading, flexShrink: 1 },
    more: { flexDirection: "row", gap: 4, alignItems: "center", minHeight: 48 },
    loading: { backgroundColor: "#DFE7DF", boxShadow: "none" },
    link: { fontWeight: "600", color: palette.teal, fontSize: 13 },
    row: { flexDirection: "row", gap: 10 },
    stack: { flexDirection: "column" },
    fullRow: { flexBasis: "auto" },
    card: { paddingHorizontal: spacing.sm, paddingVertical: 12, borderRadius: radius.md, flexDirection: "row", gap: spacing.sm, alignItems: "center" },
    books: { flexGrow: 1.9, flexBasis: 0, minHeight: 65, backgroundColor: "#FFFDF9", boxShadow: "0 5px 14px rgba(69,47,15,0.08)" },
    print: { flexGrow: 1, flexBasis: 0, minHeight: 65, backgroundColor: palette.jade },
    icon: { backgroundColor: palette.mint, padding: 7, borderRadius: radius.md },
    copy: { flex: 1, gap: 3 },
    value: { fontSize: fontSize.sm, fontWeight: "700", color: palette.ink, letterSpacing: -0.3 },
    caption: { fontSize: fontSize.xs, color: "#34423E" },
    overdue: { fontSize: fontSize.xs, fontWeight: "600", color: palette.error },
});
