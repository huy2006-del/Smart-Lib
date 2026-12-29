import { useState } from "react";
import {
    ActivityIndicator,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import { useReportIncident } from "../hooks/usePrinting";
import { getPrintError } from "../services/printing.service";
import type { IncidentReportResult } from "../types/printing";

type Props = {
    jobId: string;
    jobCode: string;
    paymentRef: string | null;
    onBack: () => void;
};

const CATEGORIES = [
    { key: "PRINTER_JAM", label: "Kẹt giấy / máy lỗi" },
    { key: "PARTIAL_PRINT", label: "In thiếu trang" },
    { key: "PRINT_CHARGED_FAILED", label: "Đã trừ tiền nhưng không in" },
    { key: "OTHER", label: "Sự cố khác" },
];

export default function ReportIncidentScreen({
    jobId,
    jobCode,
    paymentRef,
    onBack,
}: Props) {
    const reportMutation = useReportIncident();
    const [occurredAt] = useState(() => new Date().toISOString());
    const [category, setCategory] = useState("PRINTER_JAM");
    const [description, setDescription] = useState("");
    const [errMsg, setErrMsg] = useState<string | null>(null);
    const [receipt, setReceipt] = useState<IncidentReportResult | null>(null);

    async function handleSend() {
        if (reportMutation.isPending) return;
        if (description.trim().length < 5) {
            setErrMsg("Vui lòng nhập mô tả ngắn gọn (ít nhất 5 ký tự)");
            return;
        }

        setErrMsg(null);
        try {
            const res = await reportMutation.mutateAsync({
                job_id: jobId,
                job_code: jobCode,
                payment_ref: paymentRef,
                occurred_at: occurredAt,
                category,
                description: description.trim(),
            });
            setReceipt(res);
        } catch (err) {
            setErrMsg(getPrintError(err));
        }
    }

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.frame}>
                    <View style={styles.header}>
                        <Pressable onPress={onBack} style={styles.backBtn}>
                            <Ionicons
                                name="arrow-back"
                                size={22}
                                color={colors.text}
                            />
                        </Pressable>
                        <Text style={styles.title}>Báo sự cố</Text>
                    </View>

                    <View style={styles.infoCard}>
                        <Text style={styles.sectionTitle}>
                            Thông tin đính kèm tự động
                        </Text>

                        <View style={[styles.infoRow, styles.rowDivider]}>
                            <Text style={styles.infoLabel}>Mã lệnh in</Text>
                            <Text style={styles.infoValue}>#{jobCode}</Text>
                        </View>
                        <View style={[styles.infoRow, styles.rowDivider]}>
                            <Text style={styles.infoLabel}>Mã giao dịch</Text>
                            <Text style={styles.infoValue}>
                                {paymentRef ?? "Không có"}
                            </Text>
                        </View>
                        <View style={styles.infoRow}>
                            <Text style={styles.infoLabel}>Thời điểm</Text>
                            <Text style={styles.infoValue}>
                                {new Date(occurredAt).toLocaleString()}
                            </Text>
                        </View>

                        <View style={styles.privacyBanner}>
                            <Ionicons
                                name="shield-checkmark-outline"
                                size={16}
                                color={colors.primary}
                            />
                            <Text style={styles.privacyText}>
                                Phiếu hỗ trợ không đính kèm nội dung tệp in của
                                bạn.
                            </Text>
                        </View>
                    </View>

                    {receipt ? (
                        <View style={styles.successBox}>
                            <View style={styles.successRow}>
                                <Ionicons
                                    name="checkmark-circle"
                                    size={22}
                                    color={colors.success}
                                />
                                <Text style={styles.successTitle}>
                                    Đã gửi phiếu sự cố
                                </Text>
                            </View>
                            <Text style={styles.successSub}>
                                Mã phiếu: {receipt.ticket_code} · Trạng thái:{" "}
                                {receipt.status === "OPEN"
                                    ? "Đang tiếp nhận"
                                    : receipt.status}{" "}
                                (Hỗ trợ tầng {receipt.level})
                            </Text>
                            <Text style={styles.infoLabel}>
                                Mã hệ thống: {receipt.ticket_id}
                            </Text>
                            <Text style={styles.infoLabel}>
                                Thời gian tạo:{" "}
                                {new Date(receipt.occurred_at).toLocaleString()}
                            </Text>
                            <Pressable
                                onPress={onBack}
                                style={styles.submitBtn}
                            >
                                <Text style={styles.submitBtnText}>
                                    Quay lại
                                </Text>
                            </Pressable>
                        </View>
                    ) : (
                        <View style={styles.formCard}>
                            <Text style={styles.sectionTitle}>Loại sự cố</Text>
                            <View style={styles.chipWrap}>
                                {CATEGORIES.map((c) => {
                                    const active = category === c.key;
                                    return (
                                        <Pressable
                                            key={c.key}
                                            onPress={() => setCategory(c.key)}
                                            style={[
                                                styles.chip,
                                                active && styles.chipActive,
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.chipText,
                                                    active &&
                                                        styles.chipTextActive,
                                                ]}
                                            >
                                                {c.label}
                                            </Text>
                                        </Pressable>
                                    );
                                })}
                            </View>

                            <Text style={styles.sectionTitle}>
                                Mô tả chi tiết
                            </Text>
                            <TextInput
                                value={description}
                                onChangeText={setDescription}
                                placeholder="Nhập tình trạng máy in hoặc lỗi bạn gặp phải..."
                                placeholderTextColor={colors.textSecondary}
                                multiline
                                numberOfLines={4}
                                style={styles.textarea}
                            />

                            {errMsg && (
                                <Text style={styles.errorText}>{errMsg}</Text>
                            )}

                            <Pressable
                                onPress={handleSend}
                                disabled={reportMutation.isPending}
                                style={({ pressed }) => [
                                    styles.submitBtn,
                                    (reportMutation.isPending || pressed) && {
                                        opacity: 0.8,
                                    },
                                ]}
                            >
                                {reportMutation.isPending ? (
                                    <ActivityIndicator color={colors.surface} />
                                ) : (
                                    <Text style={styles.submitBtnText}>
                                        Gửi phiếu sự cố
                                    </Text>
                                )}
                            </Pressable>
                        </View>
                    )}
                </View>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    scrollContent: {
        padding: spacing.md,
        paddingBottom: spacing.xl,
        alignItems: "center",
    },
    frame: {
        width: "100%",
        maxWidth: 440,
        gap: 14,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        paddingVertical: 4,
    },
    backBtn: {
        padding: 4,
    },
    title: {
        fontSize: fontSize.xl,
        fontWeight: "700",
        color: colors.text,
    },
    infoCard: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        padding: spacing.md,
        gap: 6,
    },
    formCard: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        padding: spacing.md,
        gap: 12,
    },
    sectionTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    infoRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        paddingVertical: 8,
    },
    rowDivider: {
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },
    infoLabel: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    infoValue: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    privacyBanner: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        backgroundColor: `${colors.primary}14`,
        borderRadius: radius.sm,
        padding: 10,
        marginTop: 4,
    },
    privacyText: {
        flex: 1,
        fontSize: fontSize.xs,
        color: colors.primary,
    },
    chipWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 8,
    },
    chip: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceSecondary,
    },
    chipActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
    },
    chipText: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.text,
    },
    chipTextActive: {
        color: colors.surface,
    },
    textarea: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: 12,
        minHeight: 100,
        textAlignVertical: "top",
        fontSize: fontSize.sm,
        color: colors.text,
        backgroundColor: colors.surfaceSecondary,
    },
    errorText: {
        fontSize: fontSize.xs,
        color: colors.error,
    },
    submitBtn: {
        backgroundColor: colors.primary,
        borderRadius: radius.lg,
        paddingVertical: 15,
        alignItems: "center",
        justifyContent: "center",
    },
    submitBtnText: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.surface,
    },
    successBox: {
        backgroundColor: `${colors.success}1A`,
        borderRadius: radius.lg,
        padding: spacing.md,
        gap: 10,
    },
    successRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    successTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.success,
    },
    successSub: {
        fontSize: fontSize.sm,
        color: colors.text,
    },
});
