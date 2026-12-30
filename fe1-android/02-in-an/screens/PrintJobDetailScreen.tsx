import { useEffect, useState } from "react";
import {
    ActivityIndicator,
    AppState,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { useQueryClient } from "@tanstack/react-query";
import { env } from "../../src/shared/config/env";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import { FileDocBadge } from "../components/JobCard";
import {
    useCampuses,
    useCancelPrintJob,
    usePrintJobDetail,
    useRetryHoldPrintJob,
} from "../hooks/usePrinting";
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

function formatRemainingTime(expiresAt: string | null, nowMs: number) {
    if (!expiresAt) return null;
    const diffMs = new Date(expiresAt).getTime() - nowMs;
    if (diffMs <= 0) return "Đã hết hạn";
    const totalMinutes = Math.ceil(diffMs / 60000);
    if (totalMinutes >= 60) {
        const hours = Math.ceil(totalMinutes / 60);
        return `Còn ${hours} giờ`;
    }
    return `Còn ${totalMinutes} phút`;
}

function getExpectedRefund(job: PrintJob): number {
    if (job.payment_mode !== "PER_JOB" || job.amount_paid <= 0) return 0;
    if (job.status === "PARTIAL") {
        return Math.max(0, job.amount_paid - job.amount_captured);
    }
    if (job.status === "CANCELLED" || job.status === "EXPIRED") {
        return job.amount_paid;
    }
    return 0;
}

function getHeroMeta(job: PrintJob) {
    const missingSheets = Math.max(0, job.sheets_planned - job.sheets_printed);
    const expectedRefund = getExpectedRefund(job);

    switch (job.status) {
        case "HELD":
            return {
                title: "Sẵn sàng in",
                subtitle:
                    job.amount_held === 0
                        ? "Lệnh miễn phí · Hãy đến máy in"
                        : "Đã thanh toán · Hãy đến máy in",
                icon: "checkmark-circle" as const,
                color: colors.primary,
                bg: `${colors.primary}14`,
            };
        case "AWAITING_PAYMENT":
            return {
                title: "Chờ thanh toán",
                subtitle: "Hoàn tất thanh toán để sẵn sàng in tại máy",
                icon: "card" as const,
                color: colors.accent,
                bg: `${colors.accent}1A`,
            };
        case "HOLD_FAILED":
            return {
                title: "Chưa giữ được tiền ví",
                subtitle: "Số dư ví chưa đủ hoặc ví đang bận, hãy nạp thêm rồi thử lại",
                icon: "alert-circle" as const,
                color: colors.error,
                bg: `${colors.error}16`,
            };
        case "RELEASED":
        case "PRINTING":
            return {
                title: "Đang in tại máy",
                subtitle: job.printer_name
                    ? `Đang in ${job.sheets_printed}/${job.sheets_planned} tờ tại ${job.printer_name}`
                    : "Đang gửi tài liệu đến máy in",
                icon: "print" as const,
                color: colors.info,
                bg: `${colors.info}18`,
            };
        case "COMPLETED":
            return {
                title: "Đã in xong",
                subtitle: `Hoàn tất ${job.sheets_printed}/${job.sheets_planned} tờ`,
                icon: "checkmark-circle" as const,
                color: colors.success,
                bg: `${colors.success}18`,
            };
        case "PARTIAL":
            return {
                title: "In chưa đủ trang",
                subtitle:
                    job.amount_refunded > 0
                        ? `Đã in ${job.sheets_printed}/${job.sheets_planned} tờ (thiếu ${missingSheets} tờ) · Đã hoàn ${formatMoney(job.amount_refunded)}`
                        : expectedRefund > 0
                        ? `Đã in ${job.sheets_printed}/${job.sheets_planned} tờ (thiếu ${missingSheets} tờ) · Đang chờ xác nhận hoàn tiền`
                        : `Đã in ${job.sheets_printed}/${job.sheets_planned} tờ (thiếu ${missingSheets} tờ)`,
                icon: "warning" as const,
                color: colors.error,
                bg: `${colors.error}16`,
            };
        case "CANCELLED":
            return {
                title: "Đã hủy lệnh",
                subtitle:
                    job.amount_refunded > 0
                        ? `Hệ thống đã xác nhận hoàn ${formatMoney(job.amount_refunded)}`
                        : expectedRefund > 0
                        ? "Đã hủy lệnh · Khoản hoàn tiền đang chờ hệ thống xác nhận"
                        : "Lệnh in đã được hủy và nhả tờ miễn phí (nếu có)",
                icon: "close-circle" as const,
                color: colors.textSecondary,
                bg: `${colors.textSecondary}16`,
            };
        case "EXPIRED":
            return {
                title: "Lệnh đã hết hạn",
                subtitle:
                    job.amount_refunded > 0
                        ? `Đã hết hạn · Đã hoàn ${formatMoney(job.amount_refunded)}`
                        : expectedRefund > 0
                        ? "Đã hết hạn · Khoản hoàn tiền đang chờ hệ thống xác nhận"
                        : "Quá thời gian giữ lệnh hoặc thanh toán",
                icon: "time" as const,
                color: colors.textSecondary,
                bg: `${colors.textSecondary}16`,
            };
        default:
            return {
                title: "Đang xử lý",
                subtitle: "Vui lòng chờ hệ thống cập nhật trạng thái",
                icon: "hourglass" as const,
                color: colors.primary,
                bg: `${colors.primary}14`,
            };
    }
}

export default function PrintJobDetailScreen({
    jobId,
    paymentFromCreate,
    onBack,
    onOpenQr,
    onOpenIncident,
}: Props) {
    const router = useRouter();
    const queryClient = useQueryClient();
    const campusesQuery = useCampuses();
    const { data: job, isPending, error, refetch } = usePrintJobDetail(jobId);
    const cancelMutation = useCancelPrintJob();
    const retryHoldMutation = useRetryHoldPrintJob();

    const [askCancel, setAskCancel] = useState(false);
    const [paying, setPaying] = useState(false);
    const [actionMsg, setActionMsg] = useState<string | null>(null);
    const [actionErr, setActionErr] = useState<string | null>(null);
    const [nowMs, setNowMs] = useState(() => Date.now());

    // cap nhat dong ho dem nguoc theo expires_at
    useEffect(() => {
        const timer = setInterval(() => {
            setNowMs(Date.now());
        }, 30000);
        return () => clearInterval(timer);
    }, []);

    // tu dong tai lai trang thai khi nguoi dung quay ve tu trang thanh toan
    useEffect(() => {
        const sub = AppState.addEventListener("change", (nextState) => {
            if (nextState === "active") {
                refetch();
                queryClient.invalidateQueries({
                    queryKey: ["printing", "jobs"],
                });
                queryClient.invalidateQueries({
                    queryKey: ["printing", "free-quota"],
                });
            }
        });
        return () => sub.remove();
    }, [queryClient, refetch]);

    const paymentObj = job?.payment ?? paymentFromCreate;

    const canCancel =
        job?.status === "AWAITING_PAYMENT" ||
        job?.status === "HELD" ||
        job?.status === "HOLD_FAILED";

    const campusObj = campusesQuery.data?.find((c) => c.id === job?.campus_id);
    const campusLabel = campusObj
        ? campusObj.name.split(" - ")[0]
        : "Cơ sở 1";

    async function doCancel() {
        if (!job || cancelMutation.isPending) return;
        setActionErr(null);
        setActionMsg(null);
        try {
            const updated = await cancelMutation.mutateAsync(job.id);
            setAskCancel(false);
            if (updated.amount_refunded > 0) {
                setActionMsg(
                    `Đã hủy lệnh in. Hệ thống đã xác nhận hoàn ${formatMoney(
                        updated.amount_refunded
                    )}.`
                );
            } else if (updated.amount_paid > 0) {
                setActionMsg(
                    "Đã hủy lệnh in. Khoản hoàn tiền đang chờ hệ thống xác nhận, bạn hãy kiểm tra lại sau ít phút."
                );
            } else {
                setActionMsg("Đã hủy lệnh in và nhả tờ miễn phí (nếu có).");
            }
        } catch (err) {
            setActionErr(getPrintError(err));
        }
    }

    async function handleRetryHold() {
        if (!job || retryHoldMutation.isPending) return;
        setActionErr(null);
        setActionMsg(null);
        try {
            const updated = await retryHoldMutation.mutateAsync(job.id);
            if (updated.status === "HELD") {
                setActionMsg(
                    "Giữ tiền thành công. Lệnh đã sẵn sàng để quét QR tại máy in."
                );
            }
        } catch (err) {
            setActionErr(getPrintError(err));
        }
    }

    async function handlePayNow() {
        if (!job || paying) return;
        setActionErr(null);
        setActionMsg(null);
        setPaying(true);
        try {
            if (env.dataMode === "api") {
                if (!paymentObj?.pay_url) {
                    setActionErr(
                        "API chi tiết chưa trả lại liên kết thanh toán cho lệnh cũ này. Bạn có thể mở tab Ví để kiểm tra hoặc hủy tạo lệnh mới."
                    );
                    return;
                }
                await WebBrowser.openBrowserAsync(paymentObj.pay_url);
                // quay lai tu cong thanh toan -> tai lai trang thai lenh ngay
                await refetch();
                await queryClient.invalidateQueries({
                    queryKey: ["printing", "jobs"],
                });
                await queryClient.invalidateQueries({
                    queryKey: ["printing", "free-quota"],
                });
            } else {
                mockPayJobSuccess(job.id);
                await queryClient.invalidateQueries({
                    queryKey: ["printing", "jobs"],
                });
                await queryClient.invalidateQueries({
                    queryKey: ["printing", "job", job.id],
                });
                setActionMsg(
                    "Thanh toán thành công. Lệnh đã sẵn sàng để quét QR tại máy in."
                );
            }
        } catch (err) {
            setActionErr(getPrintError(err));
        } finally {
            setPaying(false);
        }
    }

    const hero = job ? getHeroMeta(job) : null;
    const remainingLabel = job ? formatRemainingTime(job.expires_at, nowMs) : null;
    const missingSheets = job
        ? Math.max(0, job.sheets_planned - job.sheets_printed)
        : 0;
    const expectedRefund = job ? getExpectedRefund(job) : 0;
    const isRefundPending =
        job !== undefined && job.amount_refunded === 0 && expectedRefund > 0;
    const showPrintedProgress =
        job !== undefined &&
        (job.status === "PRINTING" ||
            job.status === "COMPLETED" ||
            job.status === "PARTIAL");

    const isPaidOrFree =
        job !== undefined &&
        job.status !== "AWAITING_PAYMENT" &&
        job.status !== "PENDING_HOLD" &&
        job.status !== "HOLD_FAILED" &&
        !(
            job.status === "CANCELLED" &&
            job.amount_paid === 0 &&
            job.amount_held > 0
        ) &&
        !(
            job.status === "EXPIRED" &&
            job.amount_paid === 0 &&
            job.amount_held > 0
        );

    const isStep3Done =
        job?.status === "COMPLETED" ||
        job?.status === "RELEASED" ||
        job?.status === "PRINTING";

    const isStep3Active = job?.status === "HELD";

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.frame}>
                    <View style={styles.header}>
                        <View style={styles.headerLeft}>
                            <Pressable onPress={onBack} style={styles.backBtn}>
                                <Ionicons
                                    name="arrow-back"
                                    size={22}
                                    color={colors.text}
                                />
                            </Pressable>
                            <Text style={styles.title}>Chi tiết lệnh in</Text>
                        </View>
                        {job && (
                            <Text style={styles.codeBadge}>#{job.code}</Text>
                        )}
                    </View>

                    {isPending && (
                        <View style={styles.centerBox}>
                            <ActivityIndicator color={colors.primary} />
                        </View>
                    )}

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
                            <Text style={styles.successText}>{actionMsg}</Text>
                        </View>
                    )}

                    {actionErr && (
                        <Text style={styles.errorText}>{actionErr}</Text>
                    )}

                    {job && hero && (
                        <>
                            <View
                                style={[
                                    styles.heroCard,
                                    { backgroundColor: hero.bg },
                                ]}
                            >
                                <View style={styles.heroLeft}>
                                    <View style={styles.heroTitleRow}>
                                        <Ionicons
                                            name={hero.icon}
                                            size={30}
                                            color={hero.color}
                                        />
                                        <Text
                                            style={[
                                                styles.heroTitle,
                                                { color: hero.color },
                                            ]}
                                        >
                                            {hero.title}
                                        </Text>
                                    </View>
                                    <Text style={styles.heroSub}>
                                        {hero.subtitle}
                                    </Text>

                                    {remainingLabel &&
                                        (job.status === "HELD" ||
                                            job.status ===
                                                "AWAITING_PAYMENT") && (
                                            <View style={styles.timePill}>
                                                <Ionicons
                                                    name="time-outline"
                                                    size={15}
                                                    color={hero.color}
                                                />
                                                <Text
                                                    style={[
                                                        styles.timePillText,
                                                        { color: hero.color },
                                                    ]}
                                                >
                                                    {remainingLabel}
                                                </Text>
                                            </View>
                                        )}
                                </View>

                                <View style={styles.planeWrap}>
                                    <View
                                        style={[
                                            styles.planeHalo,
                                            {
                                                backgroundColor: `${hero.color}1C`,
                                            },
                                        ]}
                                    />
                                    <Ionicons
                                        name="sparkles"
                                        size={12}
                                        color={hero.color}
                                        style={styles.planeSparkle}
                                    />
                                    <Ionicons
                                        name="paper-plane"
                                        size={42}
                                        color={hero.color}
                                    />
                                </View>
                            </View>

                            <View style={styles.fileCard}>
                                <FileDocBadge fileName={job.original_name} />
                                <View style={{ flex: 1, gap: 2 }}>
                                    <Text
                                        style={styles.fileName}
                                        numberOfLines={1}
                                    >
                                        {job.original_name ??
                                            `Lệnh #${job.code}`}
                                    </Text>
                                    <Text style={styles.subText}>
                                        {job.sheets_planned} tờ
                                        {job.page_range
                                            ? ` · Trang ${job.page_range}`
                                            : ""}
                                    </Text>
                                </View>
                                <Ionicons
                                    name="chevron-forward"
                                    size={16}
                                    color={colors.textSecondary}
                                />
                            </View>

                            <View style={styles.detailsList}>
                                <View
                                    style={[
                                        styles.detailRow,
                                        styles.rowDivider,
                                    ]}
                                >
                                    <View style={styles.detailLabelWrap}>
                                        <Ionicons
                                            name="location-outline"
                                            size={18}
                                            color={colors.text}
                                        />
                                        <Text style={styles.detailLabel}>
                                            Cơ sở
                                        </Text>
                                    </View>
                                    <Text style={styles.detailValue}>
                                        {campusLabel}
                                    </Text>
                                </View>

                                <View
                                    style={[
                                        styles.detailRow,
                                        styles.rowDivider,
                                    ]}
                                >
                                    <View style={styles.detailLabelWrap}>
                                        <Ionicons
                                            name="layers-outline"
                                            size={18}
                                            color={colors.text}
                                        />
                                        <Text style={styles.detailLabel}>
                                            Khổ giấy · Màu in · Mặt giấy
                                        </Text>
                                    </View>
                                    <Text style={styles.detailValue}>
                                        {job.paper_size} ·{" "}
                                        {job.color === "COLOR"
                                            ? "In màu"
                                            : "Đen trắng"}{" "}
                                        · {job.duplex ? "Hai mặt" : "Một mặt"}
                                    </Text>
                                </View>

                                <View
                                    style={[
                                        styles.detailRow,
                                        styles.rowDivider,
                                    ]}
                                >
                                    <View style={styles.detailLabelWrap}>
                                        <Ionicons
                                            name="copy-outline"
                                            size={18}
                                            color={colors.text}
                                        />
                                        <Text style={styles.detailLabel}>
                                            Số bản · Số tờ
                                        </Text>
                                    </View>
                                    <Text style={styles.detailValue}>
                                        {job.copies} bản · {job.sheets_planned}{" "}
                                        tờ
                                    </Text>
                                </View>

                                <View
                                    style={[
                                        styles.detailRow,
                                        styles.rowDivider,
                                    ]}
                                >
                                    <View style={styles.detailLabelWrap}>
                                        <Ionicons
                                            name="gift-outline"
                                            size={18}
                                            color={colors.text}
                                        />
                                        <Text style={styles.detailLabel}>
                                            Miễn phí
                                        </Text>
                                    </View>
                                    <Text style={styles.detailValue}>
                                        {job.free_sheets_held} tờ
                                    </Text>
                                </View>

                                <View
                                    style={[
                                        styles.detailRow,
                                        (showPrintedProgress ||
                                            job.amount_refunded > 0 ||
                                            isRefundPending ||
                                            Boolean(job.printer_name)) &&
                                            styles.rowDivider,
                                    ]}
                                >
                                    <View style={styles.detailLabelWrap}>
                                        <Ionicons
                                            name="wallet-outline"
                                            size={18}
                                            color={colors.text}
                                        />
                                        <Text style={styles.detailLabel}>
                                            {job.amount_paid > 0
                                                ? "Đã thanh toán"
                                                : "Cần thanh toán"}
                                        </Text>
                                    </View>
                                    <Text style={styles.detailValueBold}>
                                        {job.amount_held === 0
                                            ? "0đ"
                                            : formatMoney(
                                                  job.amount_paid > 0
                                                      ? job.amount_paid
                                                      : job.amount_held
                                              )}
                                    </Text>
                                </View>

                                {showPrintedProgress && (
                                    <View
                                        style={[
                                            styles.detailRow,
                                            (job.status === "PARTIAL" ||
                                                job.amount_refunded > 0 ||
                                                isRefundPending ||
                                                Boolean(job.printer_name)) &&
                                                styles.rowDivider,
                                        ]}
                                    >
                                        <View style={styles.detailLabelWrap}>
                                            <Ionicons
                                                name="checkmark-done-outline"
                                                size={18}
                                                color={colors.primary}
                                            />
                                            <Text style={styles.detailLabel}>
                                                Số tờ đã in
                                            </Text>
                                        </View>
                                        <Text style={styles.detailValue}>
                                            {job.sheets_printed}/
                                            {job.sheets_planned} tờ
                                        </Text>
                                    </View>
                                )}

                                {job.status === "PARTIAL" &&
                                    missingSheets > 0 && (
                                        <View
                                            style={[
                                                styles.detailRow,
                                                (job.amount_refunded > 0 ||
                                                    isRefundPending ||
                                                    Boolean(
                                                        job.printer_name
                                                    )) &&
                                                    styles.rowDivider,
                                            ]}
                                        >
                                            <View
                                                style={styles.detailLabelWrap}
                                            >
                                                <Ionicons
                                                    name="alert-circle-outline"
                                                    size={18}
                                                    color={colors.error}
                                                />
                                                <Text
                                                    style={styles.detailLabel}
                                                >
                                                    Số tờ in thiếu
                                                </Text>
                                            </View>
                                            <Text
                                                style={[
                                                    styles.detailValueBold,
                                                    { color: colors.error },
                                                ]}
                                            >
                                                {missingSheets} tờ
                                            </Text>
                                        </View>
                                    )}

                                {job.amount_refunded > 0 && (
                                    <View
                                        style={[
                                            styles.detailRow,
                                            Boolean(job.printer_name) &&
                                                styles.rowDivider,
                                        ]}
                                    >
                                        <View style={styles.detailLabelWrap}>
                                            <Ionicons
                                                name="return-down-back-outline"
                                                size={18}
                                                color={colors.success}
                                            />
                                            <Text style={styles.detailLabel}>
                                                Đã hoàn tiền
                                            </Text>
                                        </View>
                                        <Text
                                            style={[
                                                styles.detailValueBold,
                                                { color: colors.success },
                                            ]}
                                        >
                                            {formatMoney(job.amount_refunded)}
                                        </Text>
                                    </View>
                                )}

                                {isRefundPending && (
                                    <View
                                        style={[
                                            styles.detailRow,
                                            Boolean(job.printer_name) &&
                                                styles.rowDivider,
                                        ]}
                                    >
                                        <View style={styles.detailLabelWrap}>
                                            <Ionicons
                                                name="time-outline"
                                                size={18}
                                                color={colors.warning}
                                            />
                                            <Text style={styles.detailLabel}>
                                                Hoàn tiền
                                            </Text>
                                        </View>
                                        <Text
                                            style={[
                                                styles.detailValue,
                                                { color: colors.warning },
                                            ]}
                                        >
                                            Chờ xác nhận (
                                            {formatMoney(expectedRefund)})
                                        </Text>
                                    </View>
                                )}

                                {job.printer_name && (
                                    <View style={styles.detailRow}>
                                        <View style={styles.detailLabelWrap}>
                                            <Ionicons
                                                name="print-outline"
                                                size={18}
                                                color={colors.text}
                                            />
                                            <Text style={styles.detailLabel}>
                                                Máy in
                                            </Text>
                                        </View>
                                        <Text style={styles.detailValue}>
                                            {job.printer_name}
                                        </Text>
                                    </View>
                                )}
                            </View>

                            <View style={styles.stepperCard}>
                                <View style={styles.stepperTrackRow}>
                                    <View style={styles.stepDotDone}>
                                        <Ionicons
                                            name="checkmark"
                                            size={15}
                                            color={colors.surface}
                                        />
                                    </View>
                                    <View
                                        style={[
                                            styles.stepLine,
                                            isPaidOrFree &&
                                                styles.stepLineActive,
                                        ]}
                                    />
                                    <View
                                        style={
                                            isPaidOrFree
                                                ? styles.stepDotDone
                                                : styles.stepDotActiveOuter
                                        }
                                    >
                                        {isPaidOrFree ? (
                                            <Ionicons
                                                name="checkmark"
                                                size={15}
                                                color={colors.surface}
                                            />
                                        ) : (
                                            <View
                                                style={
                                                    styles.stepDotActiveInner
                                                }
                                            />
                                        )}
                                    </View>
                                    <View
                                        style={[
                                            styles.stepLine,
                                            (isStep3Active || isStep3Done) &&
                                                styles.stepLineActive,
                                        ]}
                                    />
                                    <View
                                        style={
                                            isStep3Done
                                                ? styles.stepDotDone
                                                : isStep3Active
                                                ? styles.stepDotActiveOuter
                                                : styles.stepDotIdle
                                        }
                                    >
                                        {isStep3Done ? (
                                            <Ionicons
                                                name="checkmark"
                                                size={15}
                                                color={colors.surface}
                                            />
                                        ) : isStep3Active ? (
                                            <View
                                                style={
                                                    styles.stepDotActiveInner
                                                }
                                            />
                                        ) : null}
                                    </View>
                                </View>

                                <View style={styles.stepperLabelRow}>
                                    <Text style={styles.stepLabel}>
                                        Đã tạo lệnh
                                    </Text>
                                    <Text
                                        style={[
                                            styles.stepLabel,
                                            !isPaidOrFree &&
                                                styles.stepLabelActive,
                                        ]}
                                    >
                                        {job.amount_held === 0
                                            ? "Miễn phí"
                                            : "Đã thanh toán"}
                                    </Text>
                                    <Text
                                        style={[
                                            styles.stepLabel,
                                            (isStep3Active || isStep3Done) &&
                                                styles.stepLabelActive,
                                        ]}
                                    >
                                        {isStep3Done
                                            ? "Đã in xong"
                                            : job.status === "CANCELLED"
                                            ? "Đã hủy"
                                            : "Chờ quét QR"}
                                    </Text>
                                </View>
                            </View>

                            {job.status === "AWAITING_PAYMENT" &&
                                paymentObj && (
                                    <View style={styles.paymentInfoCard}>
                                        <Text style={styles.paymentTitle}>
                                            Thông tin thanh toán
                                        </Text>
                                        <Text style={styles.subText}>
                                            Mã giao dịch:{" "}
                                            {paymentObj.payment_ref}
                                        </Text>
                                        <Text
                                            style={styles.subText}
                                            numberOfLines={2}
                                        >
                                            Mã VietQR: {paymentObj.qr_content}
                                        </Text>
                                    </View>
                                )}

                            {job.events && job.events.length > 0 && (
                                <View style={styles.card}>
                                    <Text style={styles.sectionTitle}>
                                        Lịch sử máy in
                                    </Text>
                                    {job.events.map((ev) => (
                                        <View
                                            key={ev.event_id}
                                            style={styles.eventItem}
                                        >
                                            <Text style={styles.eventType}>
                                                {ev.event_type} · {ev.sheets} tờ
                                            </Text>
                                            {ev.detail && (
                                                <Text style={styles.subText}>
                                                    {ev.detail}
                                                </Text>
                                            )}
                                        </View>
                                    ))}
                                </View>
                            )}

                            {askCancel && canCancel && (
                                <View style={styles.confirmBox}>
                                    <Text style={styles.confirmText}>
                                        Bạn chắc chắn muốn hủy lệnh #{job.code}?
                                    </Text>
                                    <View style={styles.confirmRow}>
                                        <Pressable
                                            onPress={() => setAskCancel(false)}
                                            style={styles.confirmKeepBtn}
                                        >
                                            <Text
                                                style={styles.confirmKeepText}
                                            >
                                                Giữ lệnh
                                            </Text>
                                        </Pressable>
                                        <Pressable
                                            onPress={doCancel}
                                            disabled={cancelMutation.isPending}
                                            style={[
                                                styles.confirmCancelBtn,
                                                cancelMutation.isPending && {
                                                    opacity: 0.6,
                                                },
                                            ]}
                                        >
                                            <Text
                                                style={styles.confirmCancelText}
                                            >
                                                {cancelMutation.isPending
                                                    ? "Đang hủy..."
                                                    : "Xác nhận hủy"}
                                            </Text>
                                        </Pressable>
                                    </View>
                                </View>
                            )}

                            <View style={styles.secondaryActionRow}>
                                <Pressable
                                    onPress={() => onOpenIncident(job)}
                                    style={styles.reportLinkBtn}
                                >
                                    <Ionicons
                                        name="alert-circle-outline"
                                        size={19}
                                        color={colors.primary}
                                    />
                                    <Text style={styles.reportLinkText}>
                                        Báo sự cố
                                    </Text>
                                </Pressable>

                                {canCancel && !askCancel && (
                                    <Pressable
                                        onPress={() => setAskCancel(true)}
                                        style={styles.cancelOutlineBtn}
                                    >
                                        <Ionicons
                                            name="trash-outline"
                                            size={16}
                                            color={colors.error}
                                        />
                                        <Text style={styles.cancelOutlineText}>
                                            Hủy lệnh in
                                        </Text>
                                    </Pressable>
                                )}
                            </View>

                            {job.status === "HELD" && (
                                <Pressable
                                    onPress={() => onOpenQr(job.id)}
                                    style={({ pressed }) => [
                                        styles.primaryCta,
                                        pressed && { opacity: 0.85 },
                                    ]}
                                >
                                    <Ionicons
                                        name="scan-outline"
                                        size={20}
                                        color={colors.surface}
                                    />
                                    <Text style={styles.primaryCtaText}>
                                        Quét QR máy in
                                    </Text>
                                </Pressable>
                            )}

                            {job.status === "AWAITING_PAYMENT" && (
                                <View style={{ gap: 10 }}>
                                    <Pressable
                                        onPress={handlePayNow}
                                        disabled={paying}
                                        style={({ pressed }) => [
                                            styles.primaryCta,
                                            (paying || pressed) && {
                                                opacity: 0.8,
                                            },
                                        ]}
                                    >
                                        {paying ? (
                                            <ActivityIndicator
                                                color={colors.surface}
                                            />
                                        ) : (
                                            <>
                                                <Ionicons
                                                    name="card-outline"
                                                    size={20}
                                                    color={colors.surface}
                                                />
                                                <Text
                                                    style={
                                                        styles.primaryCtaText
                                                    }
                                                >
                                                    Thanh toán{" "}
                                                    {formatMoney(
                                                        job.amount_held
                                                    )}
                                                </Text>
                                            </>
                                        )}
                                    </Pressable>

                                    <Pressable
                                        onPress={() =>
                                            router.push("/(tabs)/wallet")
                                        }
                                        style={({ pressed }) => [
                                            styles.confirmKeepBtn,
                                            pressed && { opacity: 0.75 },
                                        ]}
                                    >
                                        <Text style={styles.confirmKeepText}>
                                            Mở tab Ví để thanh toán
                                        </Text>
                                    </Pressable>
                                </View>
                            )}

                            {job.status === "HOLD_FAILED" && (
                                <Pressable
                                    onPress={handleRetryHold}
                                    disabled={retryHoldMutation.isPending}
                                    style={({ pressed }) => [
                                        styles.primaryCta,
                                        (retryHoldMutation.isPending ||
                                            pressed) && { opacity: 0.8 },
                                    ]}
                                >
                                    {retryHoldMutation.isPending ? (
                                        <ActivityIndicator
                                            color={colors.surface}
                                        />
                                    ) : (
                                        <Text style={styles.primaryCtaText}>
                                            Thử giữ tiền lại
                                        </Text>
                                    )}
                                </Pressable>
                            )}
                        </>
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
        justifyContent: "space-between",
        paddingVertical: 4,
    },
    headerLeft: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
    },
    backBtn: {
        padding: 4,
    },
    title: {
        fontSize: fontSize.xl,
        fontWeight: "700",
        color: colors.text,
    },
    codeBadge: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.primary,
    },
    centerBox: {
        paddingVertical: spacing.xl,
        alignItems: "center",
    },
    heroCard: {
        flexDirection: "row",
        alignItems: "center",
        borderRadius: radius.xl - 4,
        padding: 18,
        gap: spacing.sm,
        overflow: "hidden",
    },
    heroLeft: {
        flex: 1,
        gap: 6,
    },
    heroTitleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
    },
    heroTitle: {
        fontSize: 24,
        fontWeight: "800",
    },
    heroSub: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    timePill: {
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 6,
        backgroundColor: colors.surface,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: radius.full,
        marginTop: 6,
    },
    timePillText: {
        fontSize: fontSize.xs,
        fontWeight: "700",
    },
    planeWrap: {
        width: 78,
        height: 78,
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
    },
    planeHalo: {
        position: "absolute",
        width: 70,
        height: 70,
        borderRadius: 35,
    },
    planeSparkle: {
        position: "absolute",
        top: 6,
        left: 6,
    },
    fileCard: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md + 2,
        padding: 12,
    },
    fileName: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
    },
    subText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    detailsList: {
        paddingHorizontal: 2,
    },
    detailRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 13,
        gap: spacing.sm,
    },
    rowDivider: {
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },
    detailLabelWrap: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
    },
    detailLabel: {
        fontSize: fontSize.sm,
        color: colors.textSecondary,
    },
    detailValue: {
        fontSize: fontSize.sm,
        fontWeight: "500",
        color: colors.text,
        flexShrink: 1,
        textAlign: "right",
    },
    detailValueBold: {
        fontSize: fontSize.md,
        fontWeight: "800",
        color: colors.text,
    },
    stepperCard: {
        paddingVertical: 10,
        gap: 10,
    },
    stepperTrackRow: {
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: 26,
    },
    stepDotDone: {
        width: 26,
        height: 26,
        borderRadius: 13,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
    },
    stepDotActiveOuter: {
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: `${colors.primary}28`,
        alignItems: "center",
        justifyContent: "center",
    },
    stepDotActiveInner: {
        width: 14,
        height: 14,
        borderRadius: 7,
        backgroundColor: colors.primary,
    },
    stepDotIdle: {
        width: 22,
        height: 22,
        borderRadius: 11,
        borderWidth: 2,
        borderColor: colors.border,
        backgroundColor: colors.surface,
    },
    stepLine: {
        flex: 1,
        height: 2.5,
        backgroundColor: colors.border,
    },
    stepLineActive: {
        backgroundColor: colors.primary,
    },
    stepperLabelRow: {
        flexDirection: "row",
        justifyContent: "space-between",
    },
    stepLabel: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        textAlign: "center",
        width: 96,
    },
    stepLabelActive: {
        color: colors.primary,
        fontWeight: "700",
    },
    paymentInfoCard: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 4,
    },
    paymentTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
    },
    card: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 6,
    },
    sectionTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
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
        backgroundColor: `${colors.error}14`,
        borderWidth: 1,
        borderColor: `${colors.error}40`,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: spacing.sm,
    },
    confirmText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.error,
    },
    confirmRow: {
        flexDirection: "row",
        gap: spacing.sm,
    },
    confirmKeepBtn: {
        flex: 1,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.sm,
        paddingVertical: 10,
        alignItems: "center",
    },
    confirmKeepText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    confirmCancelBtn: {
        flex: 1,
        backgroundColor: colors.error,
        borderRadius: radius.sm,
        paddingVertical: 10,
        alignItems: "center",
    },
    confirmCancelText: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.surface,
    },
    secondaryActionRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingTop: 4,
    },
    reportLinkBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 8,
    },
    reportLinkText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.primary,
        textDecorationLine: "underline",
    },
    cancelOutlineBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        borderWidth: 1,
        borderColor: colors.error,
        backgroundColor: colors.surface,
        borderRadius: radius.md + 2,
        paddingHorizontal: 18,
        paddingVertical: 10,
    },
    cancelOutlineText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.error,
    },
    primaryCta: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
        backgroundColor: colors.primary,
        borderRadius: radius.lg,
        paddingVertical: 16,
    },
    primaryCtaText: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.surface,
    },
    successBox: {
        backgroundColor: `${colors.success}1A`,
        borderRadius: radius.md,
        padding: spacing.sm,
    },
    successText: {
        fontSize: fontSize.xs,
        color: colors.success,
        fontWeight: "600",
    },
    errorText: {
        fontSize: fontSize.xs,
        color: colors.error,
    },
    retryBtn: {
        alignSelf: "flex-start",
        paddingVertical: 4,
    },
    retryText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.primary,
    },
});
