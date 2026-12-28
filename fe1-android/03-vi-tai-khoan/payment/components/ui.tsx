import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";

import { getApiErrorMessage } from "../../../src/shared/api/error";
import AppButton from "../../../src/shared/components/AppButton";
import { colors, fontSize, radius, spacing } from "../../../src/shared/theme";
import type { Transaction, TxStatus } from "../types/payment";

type IconName = ComponentProps<typeof Ionicons>["name"];

export const money = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
export const dateTime = (iso: string) => new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
export const methodName = { VIETQR: "VietQR", MOMO: "MoMo" };
export const statusInfo: Record<TxStatus, { label: string; color: string; icon: IconName }> = {
    PENDING: { label: "Đang chờ", color: colors.warning, icon: "time-outline" },
    SUCCESS: { label: "Thành công", color: colors.success, icon: "checkmark-circle-outline" },
    FAILED: { label: "Thất bại", color: colors.error, icon: "close-circle-outline" },
    EXPIRED: { label: "Hết hạn", color: colors.error, icon: "alert-circle-outline" },
};

export function IconButton({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress: () => void; badge?: number }) {
    return (
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.iconButton}>
            <Ionicons name={icon} size={24} color={colors.primary} />
            {badge ? <Text style={styles.badge}>{badge}</Text> : null}
        </Pressable>
    );
}

export function Page({ title, onBack, right, children }: { title: string; onBack?: () => void; right?: ReactNode; children: ReactNode }) {
    return (
        <SafeAreaView style={styles.page} edges={["top"]}>
            <View style={styles.header}>
                {onBack && <IconButton icon="arrow-back" label="Quay lại" onPress={onBack} />}
                <Text style={styles.title}>{title}</Text>
                {right}
            </View>
            <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
        </SafeAreaView>
    );
}

export function IconCircle({ icon }: { icon: IconName }) {
    return (
        <View style={styles.circle}>
            <Ionicons name={icon} size={24} color={colors.primary} />
        </View>
    );
}

export function StatusLabel({ status }: { status: TxStatus }) {
    const info = statusInfo[status];
    return (
        <View style={styles.status}>
            <Ionicons name={info.icon} size={14} color={info.color} />
            <Text style={{ color: info.color, fontSize: fontSize.xs }}>{info.label}</Text>
        </View>
    );
}

export function TxRow({ tx }: { tx: Transaction }) {
    return (
        <View style={[styles.card, styles.row]}>
            <IconCircle icon={tx.kind === "PRINT" ? "print-outline" : "book-outline"} />
            <View style={styles.flex}>
                <Text style={styles.bold}>{tx.title}</Text>
                <Text style={styles.muted}>{dateTime(tx.at)}, {methodName[tx.method]}</Text>
            </View>
            <View style={styles.end}>
                <Text style={styles.bold}>{money(tx.amount)}</Text>
                <StatusLabel status={tx.status} />
            </View>
        </View>
    );
}

export function Loading() {
    return <ActivityIndicator size="large" color={colors.primary} />;
}

export function ErrorCard({ error, onRetry }: { error: unknown; onRetry: () => void }) {
    // Lỗi do app tự ném đã có câu tiếng Việt, lỗi mạng thì dùng hàm chung
    const message = error instanceof Error && !("isAxiosError" in error) ? error.message : getApiErrorMessage(error);
    return (
        <View style={styles.card}>
            <Text style={{ color: colors.error }}>{message}</Text>
            <AppButton title="Thử lại" onPress={onRetry} />
        </View>
    );
}

export const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, minHeight: 56 },
    title: { flex: 1, fontSize: fontSize.xl, fontWeight: "bold", color: colors.primary },
    content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
    card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
    row: { flexDirection: "row", alignItems: "center" },
    between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
    center: { alignItems: "center" },
    end: { alignItems: "flex-end" },
    flex: { flex: 1 },
    heading: { fontSize: fontSize.md, fontWeight: "bold", color: colors.text },
    bold: { color: colors.text, fontWeight: "600" },
    muted: { color: colors.textSecondary, fontSize: fontSize.sm },
    amount: { fontSize: fontSize.hero, fontWeight: "bold", color: colors.primary },
    link: { color: colors.primary, fontWeight: "600", textAlign: "center", padding: spacing.sm },
    circle: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.primaryLight, alignItems: "center", justifyContent: "center" },
    status: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
    iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
    badge: { position: "absolute", top: 2, right: 2, minWidth: 18, borderRadius: radius.full, overflow: "hidden", textAlign: "center", fontSize: fontSize.xs, color: colors.surface, backgroundColor: colors.error },
});
