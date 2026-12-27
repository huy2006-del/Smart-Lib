import { Linking, StyleSheet, Text, View } from "react-native";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { getApiErrorMessage } from "../../src/shared/api/error";
import AppButton from "../../src/shared/components/AppButton";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import { Bill, forgetPaymentKey, isFinePaid, payFine } from "../services/payment";

export default function FinePaymentCard({ bill, onClose }: { bill: Bill; onClose: () => void }) {
    const queryClient = useQueryClient();
    const pay = useMutation({ mutationFn: () => payFine(bill.id) });
    const check = useMutation({
        mutationFn: () => isFinePaid(bill.id),
        onSuccess: (paid) => {
            if (paid) {
                queryClient.invalidateQueries({ queryKey: ["payment"] });
            }
        },
    });

    const payment = pay.data;
    const expired = payment ? Date.parse(payment.expires_at) < Date.now() : false;
    const error = pay.error ?? check.error;
    const url = payment?.pay_url?.startsWith("https://") ? payment.pay_url : null;

    const renew = () => {
        forgetPaymentKey(bill.id);
        pay.reset();
        check.reset();
    };

    return (
        <View style={styles.card}>
            <Text style={styles.text}>{bill.title}</Text>
            <Text style={styles.amount}>{bill.amount.toLocaleString("vi-VN")} ₫</Text>
            {error && <Text style={styles.error}>{getApiErrorMessage(error)}</Text>}

            {check.data ? (
                <Text style={styles.success}>Đã thanh toán</Text>
            ) : !payment ? (
                <AppButton title="Tạo thanh toán" loading={pay.isPending} onPress={() => pay.mutate()} />
            ) : (
                <>
                    {payment.qr_content && <Text selectable style={styles.text}>{payment.qr_content}</Text>}
                    {url && !expired && <AppButton title="Mở trang thanh toán" onPress={() => Linking.openURL(url)} />}
                    <Text style={styles.text}>{expired ? "Mã đã hết hạn" : "Đang chờ thanh toán"}</Text>
                    <AppButton title="Kiểm tra trạng thái" loading={check.isPending} onPress={() => check.mutate()} />
                    {expired && <AppButton title="Tạo mã mới" onPress={renew} />}
                </>
            )}

            <AppButton title="Quay lại" onPress={onClose} />
        </View>
    );
}

const styles = StyleSheet.create({
    card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
    text: { color: colors.textSecondary },
    amount: { color: colors.text, fontSize: fontSize.hero, fontWeight: "bold" },
    error: { color: colors.error },
    success: { color: colors.success, fontSize: fontSize.lg, fontWeight: "bold" },
});
