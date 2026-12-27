import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import AppButton from "../../src/shared/components/AppButton";
import { env } from "../../src/shared/config/env";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import FinePaymentCard from "../components/FinePaymentCard";
import NotificationList from "../components/NotificationList";
import { useMockPayment, useOverview } from "../hooks/useWallet";
import { Bill, Method } from "../services/payment";

const money = (value: number) => `${value.toLocaleString("vi-VN")} ₫`;
const methodName = { MOMO: "MoMo", VIETQR: "VietQR" };
const statusInfo = {
    PENDING: { label: "Đang chờ", color: colors.warning },
    SUCCESS: { label: "Thành công", color: colors.success },
    FAILED: { label: "Thất bại", color: colors.error },
    EXPIRED: { label: "Hết hạn", color: colors.error },
};

function Line({ label, value }: { label: string; value: string }) {
    return (
        <View style={styles.line}>
            <Text style={styles.muted}>{label}</Text>
            <Text style={styles.bold}>{value}</Text>
        </View>
    );
}

export default function WalletScreen() {
    const overview = useOverview();
    const [bill, setBill] = useState<Bill | null>(null);
    const [method, setMethod] = useState<Method>("MOMO");
    const [waiting, setWaiting] = useState(false);
    const payment = useMockPayment();


    const close = () => {
        setBill(null);
        setWaiting(false);
        payment.reset();
    };

    const renderContent = () => {
        if (overview.isPending) {
            return <ActivityIndicator size="large" color={colors.primary} />;
        }

        if (overview.isError) {
            return (
                <View style={styles.card}>
                    <Text style={styles.error}>{overview.error.message}</Text>
                    <AppButton title="Thử lại" onPress={() => overview.refetch()} />
                </View>
            );
        }

        if (bill && env.dataMode === "api") {
            return <FinePaymentCard bill={bill} onClose={close} />;
        }

        // Kết quả thanh toán
        if (bill && payment.data) {
            const ok = payment.data === "SUCCESS";
            return (
                <View style={[styles.card, styles.center]}>
                    <View style={[styles.circle, { backgroundColor: ok ? colors.success : colors.error }]}>
                        <Text style={styles.circleText}>{ok ? "✓" : "✕"}</Text>
                    </View>
                    <Text style={styles.heading}>{ok ? "Đã thanh toán" : payment.data === "EXPIRED" ? "Mã đã hết hạn" : "Thanh toán thất bại"}</Text>
                    <Text style={styles.amount}>{money(bill.amount)}</Text>
                    <Text style={styles.muted}>{bill.title}</Text>
                    <View style={styles.full}>
                        {!ok && <AppButton title={payment.data === "EXPIRED" ? "Tạo mã mới" : "Thử lại"} onPress={() => payment.reset()} />}
                        <AppButton title="Về trang Ví" onPress={close} />
                    </View>
                </View>
            );
        }

        // Chờ thanh toán
        if (bill && waiting) {
            const send = (status: "SUCCESS" | "FAILED" | "EXPIRED") => payment.mutate({ bill, method, status });
            return (
                <View style={[styles.card, styles.center]}>
                    <Text style={styles.amount}>{money(bill.amount)}</Text>
                    <View style={styles.qr}>
                        <Text style={styles.muted}>QR mẫu {methodName[method]}</Text>
                    </View>
                    <Text style={styles.pending}>Đang chờ thanh toán</Text>
                    {payment.isError && <Text style={styles.error}>{payment.error.message}</Text>}
                    <View style={styles.full}>
                        <AppButton title="Giả lập thành công" loading={payment.isPending} onPress={() => send("SUCCESS")} />
                        <AppButton title="Giả lập thất bại" disabled={payment.isPending} onPress={() => send("FAILED")} />
                        <AppButton title="Giả lập hết hạn" disabled={payment.isPending} onPress={() => send("EXPIRED")} />
                        <AppButton title="Quay lại" disabled={payment.isPending} onPress={close} />
                    </View>
                </View>
            );
        }

        // Chọn cách trả
        if (bill) {
            return (
                <>
                    <View style={[styles.card, styles.center]}>
                        <Text style={styles.muted}>{bill.title}</Text>
                        <Text style={styles.amount}>{money(bill.amount)}</Text>
                        <Text style={styles.muted}>{bill.note}</Text>
                    </View>
                    <Text style={styles.heading}>Chọn cách trả</Text>
                    {(["MOMO", "VIETQR"] as const).map((item) => (
                        <Pressable
                            key={item}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: method === item }}
                            onPress={() => setMethod(item)}
                            style={[styles.card, method === item && styles.selected]}
                        >
                            <Text style={styles.bold}>{methodName[item]}</Text>
                        </Pressable>
                    ))}
                    <AppButton title={`Trả ${money(bill.amount)}`} onPress={() => setWaiting(true)} />
                    <AppButton title="Quay lại" onPress={close} />
                </>
            );
        }

        const { bills, history, quota } = overview.data;
        return (
            <>
                <NotificationList />

                <View style={styles.card}>
                    <Text style={styles.heading}>Hạn mức in tháng này</Text>
                    <Line label="Được cấp" value={`${quota.granted} trang`} />
                    <Line label="Đã dùng" value={`${quota.used} trang`} />
                    <Line label="Đang giữ" value={`${quota.held} trang`} />
                </View>

                <Text style={styles.heading}>Cần thanh toán</Text>
                {bills.length === 0 && <Text style={styles.muted}>Bạn không còn khoản nào cần trả.</Text>}
                {bills.map((item) => (
                    <View key={item.id} style={styles.card}>
                        <Line label={item.title} value={money(item.amount)} />
                        <AppButton title="Thanh toán" onPress={() => setBill(item)} />
                    </View>
                ))}

                <Text style={styles.heading}>Lịch sử giao dịch</Text>
                {history.length === 0 && <Text style={styles.muted}>
                    {env.dataMode === "api" ? "Chưa có API lịch sử giao dịch." : "Chưa có giao dịch."}
                </Text>}
                {history.map((item) => (
                    <View key={item.id} style={styles.card}>
                        <Line label={item.title} value={money(item.amount)} />
                        <Text style={{ color: statusInfo[item.status].color }}>
                            {methodName[item.method]}, {statusInfo[item.status].label.toLowerCase()}
                        </Text>
                    </View>
                ))}
            </>
        );
    };

    return (
        <SafeAreaView style={styles.container} edges={["top"]}>
            <ScrollView contentContainerStyle={styles.content}>
                <Text style={styles.title}>Ví</Text>
                {renderContent()}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: { padding: spacing.md, gap: spacing.md },
    title: { fontSize: fontSize.title, fontWeight: "bold", color: colors.primary },
    heading: { fontSize: fontSize.lg, fontWeight: "bold", color: colors.text },
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        borderWidth: 2,
        borderColor: colors.border,
        padding: spacing.md,
        gap: spacing.sm,
    },
    selected: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
    center: { alignItems: "center" },
    full: { alignSelf: "stretch", gap: spacing.sm },
    line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
    muted: { color: colors.textSecondary, flexShrink: 1 },
    bold: { color: colors.text, fontWeight: "600" },
    amount: { fontSize: fontSize.hero, fontWeight: "bold", color: colors.text },
    pending: { color: colors.warning, fontWeight: "600" },
    error: { color: colors.error },
    circle: { width: 72, height: 72, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
    circleText: { color: colors.surface, fontSize: fontSize.hero, fontWeight: "bold" },
    qr: {
        width: 200,
        height: 200,
        borderWidth: 2,
        borderStyle: "dashed",
        borderColor: colors.textSecondary,
        borderRadius: radius.md,
        alignItems: "center",
        justifyContent: "center",
    },
});
