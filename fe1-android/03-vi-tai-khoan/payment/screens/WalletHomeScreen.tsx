import { Pressable, Text, View } from "react-native";

import { useFreeQuota } from "../../../02-in-an/hooks/usePrinting";
import { useRouter } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";

import { radius, spacing } from "../../../src/shared/theme";
import { colors } from "../components/palette";
import { ErrorCard, IconButton, IconCircle, Loading, money, Page, styles, TxRow } from "../components/ui";
import { useBills, useHistory, useNotices } from "../hooks/usePayment";
import type { Bill } from "../types/payment";

type Props = { onPay: (bill: Bill) => void; onHistory: () => void; onNotices: () => void };

export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props) {
    const router = useRouter();
    const quota = useFreeQuota();
    const bills = useBills();
    const history = useHistory();
    const notices = useNotices();
    const unread = notices.data?.filter((n) => !n.read).length;
    const percent = quota.data?.granted ? Math.round((quota.data.remaining / quota.data.granted) * 100) : 0;
    const total = bills.data?.reduce((sum, b) => sum + b.amount, 0) ?? 0;
    const white = { color: colors.surface };

    return (
        <Page
            title="Smart-Lib UTH"
            right={
                <>
                    <IconButton icon="notifications-outline" label="Thông báo" badge={unread} onPress={onNotices} />
                    <IconButton icon="time-outline" label="Lịch sử giao dịch" onPress={onHistory} />
                </>
            }
        >
            {quota.isPending ? <Loading /> : quota.isError ? <ErrorCard error={quota.error} onRetry={quota.refetch} /> : (
                <View style={{ borderRadius: radius.xl, backgroundColor: colors.primary, padding: spacing.md, gap: spacing.sm, overflow: "hidden" }}>
                    <View style={{ position: "absolute", right: -50, bottom: -70, width: 220, height: 140, borderRadius: radius.full, backgroundColor: colors.primaryDark }} />
                    <View style={{ position: "absolute", right: 20, top: 16, opacity: 0.35 }}>
                        <Ionicons name="library" size={72} color={colors.surface} />
                    </View>
                    <Text style={[white, { fontWeight: "700" }]}>Tờ in miễn phí còn lại</Text>
                    <Text style={[styles.amount, white]}>{quota.data.remaining} <Text style={{ fontSize: 20 }}>/ {quota.data.granted} tờ</Text></Text>
                    <View style={styles.row}>
                        <View style={[styles.flex, { height: 10, borderRadius: radius.full, backgroundColor: "rgba(255,255,255,0.28)" }]}>
                            <View style={{ height: 10, borderRadius: radius.full, width: `${percent}%`, backgroundColor: colors.mint }} />
                        </View>
                        <Text style={[white, { fontWeight: "700" }]}>{percent}%</Text>
                    </View>
                    <Text style={white}>Đã dùng {quota.data.used} · Đang giữ {quota.data.held}</Text>
                </View>
            )}

            {bills.isPending ? <Loading /> : bills.isError ? <ErrorCard error={bills.error} onRetry={bills.refetch} /> : (
                <>
                    <Pressable
                        accessibilityRole="button"
                        disabled={!bills.data.length}
                        onPress={() => onPay(bills.data[0])}
                        style={[styles.card, styles.row, { backgroundColor: colors.cream, borderColor: colors.cream }]}
                    >
                        <Ionicons name="cash-outline" size={34} color={colors.accent} />
                        <View style={styles.flex}>
                            <Text style={styles.bold}>Cần thanh toán</Text>
                            <Text style={[styles.heading, { fontSize: 24 }]}>{money(total)}</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={22} color={colors.text} />
                    </Pressable>
                    {bills.data.length === 0 && <Text style={styles.muted}>Bạn không còn khoản nào cần trả.</Text>}
                    {bills.data.map((bill) => (
                        <View key={bill.id} style={[styles.card, styles.row]}>
                            <IconCircle icon={bill.kind === "PRINT" ? "print-outline" : "book-outline"} />
                            <View style={styles.flex}>
                                <Text style={styles.bold}>{bill.title}</Text>
                                <Text style={styles.muted} numberOfLines={1}>{bill.detail}</Text>
                                <Text style={styles.bold}>{money(bill.amount)}</Text>
                            </View>
                            <Pressable accessibilityRole="button" onPress={() => onPay(bill)} style={{ borderWidth: 1.5, borderColor: colors.primary, borderRadius: radius.full, paddingHorizontal: 12 }}>
                                <Text style={styles.link}>Thanh toán</Text>
                            </Pressable>
                        </View>
                    ))}
                </>
            )}

            <View style={styles.between}>
                <Text style={styles.heading}>Giao dịch gần đây</Text>
                <Pressable accessibilityRole="button" onPress={onHistory}>
                    <Text style={styles.link}>Xem tất cả</Text>
                </Pressable>
            </View>
            {history.isError ? <ErrorCard error={history.error} onRetry={history.refetch} /> : history.data?.slice(0, 3).map((tx) => <TxRow key={tx.id} tx={tx} />)}

            <Pressable
                accessibilityRole="button"
                accessibilityLabel="Mở trợ lý AI"
                onPress={() => router.push("/assistant")}
                style={{ alignSelf: "flex-end", width: 56, height: 56, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" }}
            >
                <Ionicons name="chatbubble-ellipses" size={28} color={colors.surface} />
            </Pressable>
        </Page>
    );
}
