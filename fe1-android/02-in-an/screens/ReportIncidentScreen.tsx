import { useState } from "react";
import {
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import AppButton from "../../src/shared/components/AppButton";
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
            // chi gui ma lenh, ma giao dich, thoi diem - khong gui noi dung file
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
            <View style={styles.header}>
                <Pressable onPress={onBack} style={styles.backBtn}>
                    <Ionicons
                        name="arrow-back"
                        size={22}
                        color={colors.primary}
                    />
                </Pressable>
                <Text style={styles.title}>Báo sự cố (UC-19)</Text>
            </View>

            <ScrollView contentContainerStyle={styles.body}>
                <View style={styles.card}>
                    <Text style={styles.sectionTitle}>
                        Thông tin đính kèm tự động
                    </Text>
                    <Text style={styles.infoLine}>Mã lệnh in: #{jobCode}</Text>
                    <Text style={styles.infoLine}>
                        Mã giao dịch: {paymentRef ?? "Không có (lệnh miễn phí)"}
                    </Text>
                    <Text style={styles.infoLine}>
                        Thời điểm: {new Date(occurredAt).toLocaleString()}
                    </Text>
                    <Text style={styles.privacyNote}>
                        Lưu ý: Phiếu hỗ trợ không đính kèm nội dung tệp in của
                        bạn.
                    </Text>
                </View>

                {receipt ? (
                    <View style={styles.successBox}>
                        <Text style={styles.successTitle}>
                            Đã gửi phiếu sự cố thành công
                        </Text>
                        <Text style={styles.infoLine}>
                            Mã phiếu: {receipt.ticket_code}
                        </Text>
                        <Text style={styles.infoLine}>
                            Đã chuyển tới thủ thư hỗ trợ tầng 1.
                        </Text>
                        <View style={{ marginTop: 10 }}>
                            <AppButton title="Quay lại" onPress={onBack} />
                        </View>
                    </View>
                ) : (
                    <View style={styles.card}>
                        <Text style={styles.sectionTitle}>Loại sự cố</Text>
                        <View style={styles.rowWrap}>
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
                                                active && styles.chipTextActive,
                                            ]}
                                        >
                                            {c.label}
                                        </Text>
                                    </Pressable>
                                );
                            })}
                        </View>

                        <Text style={styles.sectionTitle}>Mô tả chi tiết</Text>
                        <TextInput
                            value={description}
                            onChangeText={setDescription}
                            placeholder="Nhập tình trạng máy in hoặc lỗi bạn gặp phải..."
                            multiline
                            numberOfLines={4}
                            style={styles.textarea}
                        />

                        {errMsg && (
                            <Text style={styles.errorText}>{errMsg}</Text>
                        )}

                        <AppButton
                            title="Gửi phiếu sự cố"
                            onPress={handleSend}
                            loading={reportMutation.isPending}
                        />
                    </View>
                )}
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        gap: spacing.sm,
    },
    backBtn: {
        padding: spacing.xs,
    },
    title: {
        fontSize: fontSize.xl,
        fontWeight: "bold",
        color: colors.primary,
    },
    body: {
        padding: spacing.md,
        gap: spacing.md,
    },
    card: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: spacing.sm,
    },
    sectionTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    infoLine: {
        fontSize: fontSize.sm,
        color: colors.text,
    },
    privacyNote: {
        fontSize: fontSize.xs,
        color: colors.info,
        marginTop: 4,
    },
    rowWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: spacing.sm,
    },
    chip: {
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: radius.sm,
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
        color: colors.text,
        fontWeight: "600",
    },
    chipTextActive: {
        color: colors.surface,
    },
    textarea: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.sm,
        padding: spacing.sm,
        minHeight: 96,
        textAlignVertical: "top",
        fontSize: fontSize.sm,
        color: colors.text,
    },
    errorText: {
        color: colors.error,
        fontSize: fontSize.xs,
    },
    successBox: {
        backgroundColor: "#E7F5EC",
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 6,
    },
    successTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.success,
    },
});
