import { useState } from "react";
import {
    ActivityIndicator,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import * as WebBrowser from "expo-web-browser";
import { useQueryClient } from "@tanstack/react-query";
import AppButton from "../../src/shared/components/AppButton";
import { env } from "../../src/shared/config/env";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import StatusTag from "../components/StatusTag";
import { useCancelPrintJob, usePrintJobDetail } from "../hooks/usePrinting";
import { mockPayJobSuccess } from "../mocks/printing.mock";
import { formatMoney, getPrintError } from "../services/printing.service";
import type { PrintJob, PrintPaymentInfo } from "../types/printing";

type Props = {
    jobId: string;
    paymentFromCreate: PrintPaymentInfo | null;
    onBack: () => void;
    onOpenQr: (jobId: string) => void;
    onOpenIncident: (job: PrintJob) => void;
};

export default function PrintJobDetailScreen({
    jobId,
    paymentFromCreate,
    onBack,
    onOpenQr,
    onOpenIncident,
}: Props) {
    const queryClient = useQueryClient();
    const { data: job, isPending, error, refetch } = usePrintJobDetail(jobId);
    const cancelMutation = useCancelPrintJob();
    const [askCancel, setAskCancel] = useState(false);
    const [actionMsg, setActionMsg] = useState<string | null>(null);
    const [actionErr, setActionErr] = useState<string | null>(null);

    const paymentObj = job?.payment ?? paymentFromCreate;

    const canCancel =
        job?.status === "AWAITING_PAYMENT" ||
        job?.status === "HELD" ||
        job?.status === "HOLD_FAILED";

    async function doCancel() {
        if (!job || cancelMutation.isPending) return;
        setActionErr(null);
        setActionMsg(null);
        try {
            await cancelMutation.mutateAsync(job.id);
            setAskCancel(false);
            setActionMsg(
                "Đã hủy lệnh in. Tiền đã trả và tờ miễn phí (nếu có) sẽ được hoàn lại."
            );
        } catch (err) {
            setActionErr(getPrintError(err));
        }
    }

    async function handleOpenPaymentLink() {
        if (!paymentObj?.pay_url) return;
        try {
            await WebBrowser.openBrowserAsync(paymentObj.pay_url);
        } catch (err) {
            setActionErr(getPrintError(err));
        }
    }

    async function handleMockPaySuccess() {
        if (!job) return;
        mockPayJobSuccess(job.id);
        await queryClient.invalidateQueries({ queryKey: ["printing", "jobs"] });
        await queryClient.invalidateQueries({
            queryKey: ["printing", "job", job.id],
        });
        setActionMsg("Giả lập thanh toán thành công! Lệnh đã sang trạng thái Chờ nhả lệnh (HELD).");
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
                <Text style={styles.title}>
                    Chi tiết lệnh {job ? `#${job.code}` : ""}
                </Text>
            </View>

            <ScrollView contentContainerStyle={styles.body}>
                {isPending && <ActivityIndicator />}

                {error && (
                    <View style={styles.card}>
                        <Text style={styles.errorText}>
                            {getPrintError(error)}
                        </Text>
                        <Pressable
                            onPress={() => refetch()}
                            style={styles.retryBtn}
                        >
                            <Text style={styles.retryText}>Thử lại</Text>
                        </Pressable>
                    </View>
                )}

                {actionMsg && (
                    <View style={styles.successBox}>
                        <Text style={{ color: colors.success, fontSize: fontSize.xs }}>
                            {actionMsg}
                        </Text>
                    </View>
                )}

                {actionErr && (
                    <Text style={styles.errorText}>{actionErr}</Text>
                )}

                {job && (
                    <>
                        <View style={styles.card}>
                            <View style={styles.rowBetween}>
                                <Text style={styles.code}>#{job.code}</Text>
                                <StatusTag status={job.status} />
                            </View>

                            <Text style={styles.fileName}>
                                {job.original_name ?? "Tài liệu in"}
                            </Text>

                            {job.expires_at && (
                                <Text style={styles.subText}>
                                    Hạn lệnh (expires_at):{" "}
                                    {new Date(job.expires_at).toLocaleString()}
                                </Text>
                            )}

                            {job.printer_name && (
                                <Text style={styles.subText}>
                                    Máy in: {job.printer_name}
                                </Text>
                            )}

                            {job.status_reason && (
                                <Text style={styles.errorText}>
                                    Lý do: {job.status_reason}
                                </Text>
                            )}
                        </View>

                        {job.status === "AWAITING_PAYMENT" && (
                            <View style={styles.payBox}>
                                <Text style={styles.payTitle}>
                                    Chờ thanh toán (chuyển payment cho TV4)
                                </Text>
                                <Text style={styles.subText}>
                                    Số tiền cần trả:{" "}
                                    {formatMoney(job.amount_held)}
                                </Text>
                                {paymentObj && (
                                    <>
                                        <Text style={styles.subText}>
                                            Mã giao dịch:{" "}
                                            {paymentObj.payment_ref}
                                        </Text>
                                        <Text
                                            style={styles.subText}
                                            numberOfLines={2}
                                        >
                                            VietQR: {paymentObj.qr_content}
                                        </Text>
                                        <View style={{ marginTop: 8, gap: 8 }}>
                                            {env.dataMode === "api" ? (
                                                <AppButton
                                                    title="Mở link MoMo thanh toán"
                                                    onPress={
                                                        handleOpenPaymentLink
                                                    }
                                                />
                                            ) : (
                                                <AppButton
                                                    title="[Mock] Giả lập đã thanh toán → HELD"
                                                    onPress={
                                                        handleMockPaySuccess
                                                    }
                                                />
                                            )}
                                        </View>
                                    </>
                                )}
                            </View>
                        )}

                        {job.status === "HELD" && (
                            <AppButton
                                title="Quét QR máy in để nhả lệnh"
                                onPress={() => onOpenQr(job.id)}
                            />
                        )}

                        <View style={styles.card}>
                            <Text style={styles.sectionTitle}>
                                Thông số & chi phí
                            </Text>
                            <Text style={styles.infoLine}>
                                Tùy chọn: {job.copies} bản · {job.paper_size} ·{" "}
                                {job.color === "COLOR" ? "Màu" : "Đen trắng"} ·{" "}
                                {job.duplex ? "2 mặt" : "1 mặt"}
                            </Text>
                            <Text style={styles.infoLine}>
                                Số tờ đã in: {job.sheets_printed} /{" "}
                                {job.sheets_planned} tờ
                            </Text>
                            <Text style={styles.infoLine}>
                                Tờ miễn phí giữ/dùng: {job.free_sheets_held} /{" "}
                                {job.free_sheets_used} tờ
                            </Text>
                            <Text style={styles.infoLine}>
                                Tổng tiền lệnh: {formatMoney(job.amount_held)} ·
                                Đã trả: {formatMoney(job.amount_paid)}
                            </Text>
                            {job.amount_refunded > 0 && (
                                <Text
                                    style={[
                                        styles.infoLine,
                                        { color: colors.success },
                                    ]}
                                >
                                    Đã hoàn lại:{" "}
                                    {formatMoney(job.amount_refunded)}
                                </Text>
                            )}
                        </View>

                        <View style={styles.card}>
                            <Text style={styles.sectionTitle}>
                                Lịch sử sự kiện máy in
                            </Text>
                            {!job.events || job.events.length === 0 ? (
                                <Text style={styles.subText}>
                                    Chưa có sự kiện từ máy in.
                                </Text>
                            ) : (
                                job.events.map((ev) => (
                                    <View
                                        key={ev.event_id}
                                        style={styles.eventItem}
                                    >
                                        <Text style={styles.eventType}>
                                            {ev.event_type} ({ev.sheets} tờ)
                                        </Text>
                                        {ev.detail && (
                                            <Text style={styles.subText}>
                                                {ev.detail}
                                            </Text>
                                        )}
                                    </View>
                                ))
                            )}
                        </View>

                        {askCancel && canCancel && (
                            <View style={styles.confirmBox}>
                                <Text style={styles.infoLine}>
                                    Bạn chắc chắn muốn hủy lệnh #{job.code}?
                                </Text>
                                <View style={styles.actionRow}>
                                    <Pressable
                                        onPress={() => setAskCancel(false)}
                                        style={styles.reportBtn}
                                    >
                                        <Text style={styles.reportBtnText}>
                                            Không
                                        </Text>
                                    </Pressable>
                                    <Pressable
                                        onPress={doCancel}
                                        disabled={cancelMutation.isPending}
                                        style={[
                                            styles.cancelBtn,
                                            cancelMutation.isPending && {
                                                opacity: 0.5,
                                            },
                                        ]}
                                    >
                                        <Text style={styles.cancelBtnText}>
                                            {cancelMutation.isPending
                                                ? "Đang hủy..."
                                                : "Xác nhận hủy"}
                                        </Text>
                                    </Pressable>
                                </View>
                            </View>
                        )}

                        <View style={styles.actionRow}>
                            {canCancel && !askCancel && (
                                <Pressable
                                    onPress={() => setAskCancel(true)}
                                    disabled={cancelMutation.isPending}
                                    style={[
                                        styles.cancelBtn,
                                        cancelMutation.isPending && {
                                            opacity: 0.5,
                                        },
                                    ]}
                                >
                                    <Text style={styles.cancelBtnText}>
                                        Hủy lệnh
                                    </Text>
                                </Pressable>
                            )}

                            <Pressable
                                onPress={() => onOpenIncident(job)}
                                style={styles.reportBtn}
                            >
                                <Ionicons
                                    name="alert-circle-outline"
                                    size={16}
                                    color={colors.primary}
                                />
                                <Text style={styles.reportBtnText}>
                                    Báo sự cố
                                </Text>
                            </Pressable>
                        </View>
                    </>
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
        paddingBottom: spacing.xl,
    },
    card: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 6,
    },
    rowBetween: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
    },
    code: {
        fontSize: fontSize.lg,
        fontWeight: "700",
        color: colors.primary,
    },
    fileName: {
        fontSize: fontSize.md,
        fontWeight: "600",
        color: colors.text,
    },
    subText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    sectionTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
        marginBottom: 2,
    },
    infoLine: {
        fontSize: fontSize.sm,
        color: colors.text,
    },
    payBox: {
        backgroundColor: "#FEF6EA",
        borderWidth: 1,
        borderColor: "#F3D3A3",
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 4,
    },
    payTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.accent,
    },
    successBox: {
        backgroundColor: "#E7F5EC",
        padding: spacing.sm,
        borderRadius: radius.sm,
    },
    errorText: {
        color: colors.error,
        fontSize: fontSize.xs,
    },
    retryBtn: {
        alignSelf: "flex-start",
        paddingVertical: 6,
    },
    retryText: {
        color: colors.primary,
        fontWeight: "600",
        fontSize: fontSize.sm,
    },
    eventItem: {
        borderTopWidth: 1,
        borderTopColor: colors.border,
        paddingTop: 6,
        marginTop: 4,
    },
    eventType: {
        fontSize: fontSize.xs,
        fontWeight: "700",
        color: colors.text,
    },
    confirmBox: {
        backgroundColor: "#FDECEC",
        borderRadius: radius.md,
        padding: spacing.md,
        gap: spacing.sm,
    },
    actionRow: {
        flexDirection: "row",
        gap: spacing.sm,
    },
    cancelBtn: {
        flex: 1,
        borderWidth: 1,
        borderColor: colors.error,
        borderRadius: radius.md,
        paddingVertical: 12,
        alignItems: "center",
        backgroundColor: colors.surface,
    },
    cancelBtnText: {
        color: colors.error,
        fontWeight: "600",
        fontSize: fontSize.sm,
    },
    reportBtn: {
        flex: 1,
        flexDirection: "row",
        gap: 6,
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.md,
        paddingVertical: 12,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.surface,
    },
    reportBtnText: {
        color: colors.primary,
        fontWeight: "600",
        fontSize: fontSize.sm,
    },
});
