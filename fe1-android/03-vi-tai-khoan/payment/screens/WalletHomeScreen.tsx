import { Pressable, Text, View } from "react-native";

import { useFreeQuota } from "../../../02-in-an/hooks/usePrinting";
import { colors, radius, spacing } from "../../../src/shared/theme";
import { ErrorCard, IconButton, IconCircle, Loading, money, Page, styles, TxRow } from "../components/ui";
import { useBills, useHistory, useNotices } from "../hooks/usePayment";
import type { Bill } from "../types/payment";

type Props = { onPay: (bill: Bill) => void; onHistory: () => void; onNotices: () => void };

export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props) {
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
            title="Ví"
            right={
                <>
                    <IconButton icon="notifications-outline" label="Thông báo" badge={unread} onPress={onNotices} />
                    <IconButton icon="time-outline" label="Lịch sử giao dịch" onPress={onHistory} />
                </>
            }
        >
            {quota.isPending ? <Loading /> : quota.isError ? <ErrorCard error={quota.error} onRetry={quota.refetch} /> : (
                <View style={[styles.card, { backgroundColor: colors.primary }]}>
                    <Text style={white}>Tờ in miễn phí còn lại</Text>
                    <Text style={[styles.amount, white]}>{quota.data.remaining} / {quota.data.granted} tờ</Text>
                    <View style={{ height: 8, borderRadius: radius.full, backgroundColor: colors.primaryDark }}>
                        <View style={{ height: 8, borderRadius: radius.full, width: `${percent}%`, backgroundColor: colors.primaryLight }} />
                    </View>
                    <Text style={white}>Đã dùng {quota.data.used}, đang giữ {quota.data.held}</Text>
                </View>
            )}

            {bills.isPending ? <Loading /> : bills.isError ? <ErrorCard error={bills.error} onRetry={bills.refetch} /> : (
                <>
                    <View style={[styles.card, styles.between]}>
                        <Text style={styles.heading}>Cần thanh toán</Text>
                        <Text style={[styles.heading, { color: colors.accent }]}>{money(total)}</Text>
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
                            <Pressable accessibilityRole="button" onPress={() => onPay(bill)} style={{ borderWidth: 1, borderColor: colors.primary, borderRadius: radius.full, paddingHorizontal: spacing.md }}>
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
