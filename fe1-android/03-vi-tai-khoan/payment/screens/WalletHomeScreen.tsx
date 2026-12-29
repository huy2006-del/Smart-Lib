import { Pressable, Text, View } from "react-native";

import { useFreeQuota } from "../../../02-in-an/hooks/usePrinting";
import Ionicons from "@expo/vector-icons/Ionicons";

import { radius, spacing } from "../../../src/shared/theme";
import { colors } from "../../../src/shared/theme";
import { ErrorCard, IconButton, IconCircle, Loading, money, Page, styles, TxRow } from "../components/ui";
import { useBills, useHistory } from "../hooks/usePayment";
import type { Bill } from "../types/payment";

type Props = { onPay: (bill: Bill) => void; onHistory: () => void };

export default function WalletHomeScreen({ onPay, onHistory }: Props) {
    const quota = useFreeQuota();
    const bills = useBills();
    const history = useHistory();
    const percent = quota.data?.granted ? Math.round((quota.data.remaining / quota.data.granted) * 100) : 0;
    const total = bills.data?.reduce((sum, b) => sum + b.amount, 0) ?? 0;
    const white = { color: colors.surface };

    return (
        <Page
            title="Ví"
            right={<IconButton icon="time-outline" label="Lịch sử giao dịch" onPress={onHistory} />}
        >
            {quota.isPending ? <Loading /> : quota.isError ? <ErrorCard error={quota.error} onRetry={quota.refetch} /> : !quota.data.eligible || !quota.data.granted ? (
                <View style={styles.card}>
                    <Text style={styles.bold}>Tờ in miễn phí</Text>
                    <Text style={styles.muted}>Tài khoản này không được hưởng ưu đãi in miễn phí.</Text>
                </View>
            ) : (
                <View style={{ borderRadius: radius.xl, backgroundColor: colors.primary, padding: spacing.md, gap: spacing.sm, overflow: "hidden" }}>
                    <View style={{ position: "absolute", right: -50, bottom: -70, width: 220, height: 140, borderRadius: radius.full, backgroundColor: colors.primaryDark }} />
                    <View style={{ position: "absolute", right: 20, top: 16, opacity: 0.35 }}>
                        <Ionicons name="library" size={72} color={colors.surface} />
                    </View>
                    <Text style={[white, { fontWeight: "700" }]}>Tờ in miễn phí còn lại</Text>
                    <Text style={[styles.amount, white]}>{quota.data.remaining} <Text style={{ fontSize: 20 }}>/ {quota.data.granted} tờ</Text></Text>
                    <View style={styles.row}>
                        <View style={[styles.flex, { height: 10, borderRadius: radius.full, backgroundColor: "rgba(255,255,255,0.28)" }]}>
                            <View style={{ height: 10, borderRadius: radius.full, width: `${percent}%`, backgroundColor: colors.primaryLight }} />
                        </View>
                        <Text style={[white, { fontWeight: "700" }]}>{percent}%</Text>
                    </View>
                    <Text style={white}>Đã dùng {quota.data.used} · Đang giữ {quota.data.held}</Text>
                </View>
            )}

            {bills.isPending ? <Loading /> : bills.isError ? <ErrorCard error={bills.error} onRetry={bills.refetch} /> : (
                <>
                    <View style={[styles.card, styles.row, { backgroundColor: colors.surfaceSecondary }]}>
                        <Ionicons name="cash-outline" size={34} color={colors.accent} />
                        <View style={styles.flex}>
                            <Text style={styles.bold}>Tổng cần thanh toán ({bills.data.length} khoản)</Text>
                            <Text style={[styles.heading, { fontSize: 24 }]}>{money(total)}</Text>
                            <Text style={styles.muted}>Chọn khoản bên dưới để trả.</Text>
                        </View>
                    </View>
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
        </Page>
    );
}
