import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import type { HomeData } from "../hooks/useHomeData";
import { palette } from "../theme";
import { Action, Skeleton } from "./Motion";

type Props = Pick<HomeData, "loans" | "quota"> & { onDetails: () => void; compact: boolean };

export function quotaLabel(quota: HomeData["quota"]) {
    if (!quota.data) return "Chưa có dữ liệu";
    if (!quota.data.eligible) return "Không áp dụng";
    return `${quota.data.remaining} tờ`;
}

export default function ActivitySummary({ loans, quota, compact, onDetails }: Props) {
    const router = useRouter();
    const count = loans.data?.open.length;
    const due = loans.data?.upcoming.length;
    const title = count ? `${count} sách đang mượn` : "Chưa mượn sách";
    const subtitle = due ? `${due} sách sắp đến hạn` : "Không có sách sắp đến hạn";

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
                {loans.isPending ? <Skeleton style={styles.books} /> : (
                    <Action style={[styles.card, styles.books, compact && styles.fullRow]}
                        label={loans.isError ? "Thử lại tải sách đang mượn" : title + ". " + subtitle}
                        onPress={loans.isError ? () => void loans.refetch() : onDetails}>
                        <View style={styles.icon}>
                            <Ionicons name="book-outline" size={24} color={palette.teal} />
                        </View>
                        <View style={styles.copy}>
                            <Text style={styles.value}>{loans.isError ? "Lỗi tải sách" : title}</Text>
                            <Text style={styles.caption}>{loans.isError ? "Thử lại" : subtitle}</Text>
                        </View>
                        <Ionicons name={loans.isError ? "refresh" : "arrow-forward"} size={16} color={palette.ink} />
                    </Action>
                )}
                {quota.isPending ? <Skeleton style={styles.print} /> : (
                    <Action style={[styles.card, styles.print, compact && styles.fullRow]}
                        label={quota.isError ? "Thử lại tải hạn mức in" : "In miễn phí. " + quotaLabel(quota)}
                        onPress={quota.isError ? () => void quota.refetch() : () => router.navigate("/printing")}>
                        <Ionicons name="print-outline" color={palette.teal} size={24} />
                        <View style={styles.copy}>
                            <Text style={styles.value}>{quota.isError ? "Lỗi tải" : quotaLabel(quota)}</Text>
                            <Text style={styles.caption}>{quota.isError ? "Thử lại" : "In miễn phí"}</Text>
                        </View>
                    </Action>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    section: { paddingHorizontal: 5 },
    heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 2 },
    title: { fontSize: 20, fontWeight: "800", letterSpacing: -0.5, color: palette.ink, flexShrink: 1 },
    more: { flexDirection: "row", gap: 4, alignItems: "center", minHeight: 44 },
    link: { fontWeight: "600", color: palette.teal, fontSize: 13 },
    row: { flexDirection: "row", gap: 10 },
    stack: { flexDirection: "column" },
    fullRow: { flexBasis: "auto" },
    card: { paddingHorizontal: 10, paddingVertical: 11, borderRadius: 13, flexDirection: "row", gap: 7, alignItems: "center" },
    books: { flexGrow: 1.9, flexBasis: 0, minHeight: 65, backgroundColor: "#FFFDF9", boxShadow: "0 5px 14px rgba(69,47,15,0.08)" },
    print: { flexGrow: 1, flexBasis: 0, minHeight: 65, backgroundColor: palette.jade },
    icon: { backgroundColor: palette.mint, padding: 7, borderRadius: 11 },
    copy: { flex: 1, gap: 3 },
    value: { fontSize: 14, fontWeight: "700", color: palette.ink, letterSpacing: -0.3 },
    caption: { fontSize: 12, color: "#34423E" },
});
