import { useEffect, useState } from "react";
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
import * as WebBrowser from "expo-web-browser";
import AppButton from "../../src/shared/components/AppButton";
import { env } from "../../src/shared/config/env";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import {
    useActiveIncident,
    useCampuses,
    useCreatePrintJob,
    usePrintQuote,
} from "../hooks/usePrinting";
import { expireMockQuote } from "../mocks/printing.mock";
import {
    formatMoney,
    getPrintError,
    getPrintFilePreview,
    makeIdemKey,
} from "../services/printing.service";
import type {
    ColorMode,
    PaperSize,
    PrintFile,
    PrintJob,
    PrintQuote,
} from "../types/printing";

type Props = {
    file: PrintFile;
    onBack: () => void;
    onJobCreated: (job: PrintJob) => void;
};

export default function PrintOptionsScreen({
    file,
    onBack,
    onJobCreated,
}: Props) {
    const campusesQuery = useCampuses();
    const campuses = campusesQuery.data ?? [];

    const [campusId, setCampusId] = useState("");
    const [copies, setCopies] = useState(1);
    const [paperSize, setPaperSize] = useState<PaperSize>("A4");
    const [color, setColor] = useState<ColorMode>("BW");
    const [duplex, setDuplex] = useState(true);
    const [pageRange, setPageRange] = useState("");

    const [quote, setQuote] = useState<PrintQuote | null>(null);
    const [idemKey, setIdemKey] = useState("");
    const [quoteError, setQuoteError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);

    const [previewInfo, setPreviewInfo] = useState<string | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);

    const quoteMutation = usePrintQuote();
    const createJobMutation = useCreatePrintJob();

    const selectedCampusId = campusId || campuses[0]?.id || "";
    const incidentQuery = useActiveIncident(selectedCampusId);

    // neu doi tuy chon in thi xoa bao gia cu de nguoi dung bam xem gia lai
    useEffect(() => {
        setQuote(null);
        setIdemKey("");
        setSubmitError(null);
    }, [selectedCampusId, copies, paperSize, color, duplex, pageRange]);

    const isQuoteExpired =
        quote !== null && new Date(quote.expires_at).getTime() < Date.now();

    async function handlePreview() {
        setPreviewLoading(true);
        setPreviewInfo(null);
        try {
            const data = await getPrintFilePreview(file.id);
            if (env.dataMode === "api") {
                await WebBrowser.openBrowserAsync(data.url);
            } else {
                setPreviewInfo(
                    `Bản PDF đã chuẩn hóa (${file.page_count ?? 1} trang). Link tạm: ${data.url}`
                );
            }
        } catch (err) {
            setPreviewInfo("Không xem trước được: " + getPrintError(err));
        } finally {
            setPreviewLoading(false);
        }
    }

    async function handleGetQuote() {
        if (!selectedCampusId) {
            setQuoteError("Chưa có dữ liệu cơ sở");
            return;
        }
        setQuoteError(null);
        setSubmitError(null);

        try {
            const res = await quoteMutation.mutateAsync({
                file_id: file.id,
                campus_id: selectedCampusId,
                copies,
                paper_size: paperSize,
                color,
                duplex,
                page_range: pageRange.trim() ? pageRange.trim() : null,
            });
            setQuote(res);
            // tao 1 idempotency key moi cho quote nay, retry gui lai dung key nay
            setIdemKey(makeIdemKey());
        } catch (err) {
            setQuote(null);
            setQuoteError(getPrintError(err));
        }
    }

    async function handleSubmitJob() {
        if (!quote || createJobMutation.isPending) return;
        if (new Date(quote.expires_at).getTime() < Date.now()) {
            setSubmitError(
                "Báo giá đã hết hạn 15 phút, vui lòng bấm Xem báo giá lại."
            );
            return;
        }

        setSubmitError(null);
        const keyToSend = idemKey || makeIdemKey();
        if (!idemKey) setIdemKey(keyToSend);

        try {
            const job = await createJobMutation.mutateAsync({
                quoteId: quote.quote_id,
                idemKey: keyToSend,
            });
            onJobCreated(job);
        } catch (err) {
            setSubmitError(getPrintError(err));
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
                <Text style={styles.title}>Tùy chọn in</Text>
            </View>

            <ScrollView contentContainerStyle={styles.body}>
                {incidentQuery.data && (
                    <View style={styles.incidentBox}>
                        <Text style={styles.incidentTitle}>
                            Đang bật chế độ sự cố (in 0đ)
                        </Text>
                        <Text style={styles.incidentText}>
                            {incidentQuery.data.reason} · Tối đa{" "}
                            {incidentQuery.data.per_user_sheet_limit} tờ/người.
                        </Text>
                    </View>
                )}

                <View style={styles.card}>
                    <Text style={styles.fileName}>{file.original_name}</Text>
                    <Text style={styles.subText}>
                        {file.page_count ?? 0} trang · Trạng thái quét:{" "}
                        {file.scan_status}
                    </Text>

                    <Pressable
                        onPress={handlePreview}
                        disabled={previewLoading}
                        style={styles.outlineBtn}
                    >
                        <Ionicons
                            name="eye-outline"
                            size={16}
                            color={colors.primary}
                        />
                        <Text style={styles.outlineBtnText}>
                            {previewLoading
                                ? "Đang mở xem trước..."
                                : "Xem trước bản PDF"}
                        </Text>
                    </Pressable>

                    {previewInfo && (
                        <Text style={styles.previewText}>{previewInfo}</Text>
                    )}
                </View>

                <View style={styles.card}>
                    <Text style={styles.sectionLabel}>Cơ sở nhận bản in</Text>
                    <View style={styles.rowWrap}>
                        {campuses.map((c) => {
                            const active = c.id === selectedCampusId;
                            return (
                                <Pressable
                                    key={c.id}
                                    onPress={() => setCampusId(c.id)}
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
                                        {c.code}
                                    </Text>
                                </Pressable>
                            );
                        })}
                    </View>

                    <View style={styles.optRow}>
                        <Text style={styles.optLabel}>Số bản</Text>
                        <View style={styles.stepper}>
                            <Pressable
                                onPress={() =>
                                    setCopies((v) => Math.max(1, v - 1))
                                }
                                style={styles.stepBtn}
                            >
                                <Text style={styles.stepBtnText}>-</Text>
                            </Pressable>
                            <Text style={styles.copiesText}>{copies}</Text>
                            <Pressable
                                onPress={() =>
                                    setCopies((v) => Math.min(100, v + 1))
                                }
                                style={styles.stepBtn}
                            >
                                <Text style={styles.stepBtnText}>+</Text>
                            </Pressable>
                        </View>
                    </View>

                    <View style={styles.optRow}>
                        <Text style={styles.optLabel}>Khổ giấy</Text>
                        <View style={styles.rowWrap}>
                            {(["A4", "A3"] as PaperSize[]).map((sz) => (
                                <Pressable
                                    key={sz}
                                    onPress={() => setPaperSize(sz)}
                                    style={[
                                        styles.chip,
                                        paperSize === sz && styles.chipActive,
                                    ]}
                                >
                                    <Text
                                        style={[
                                            styles.chipText,
                                            paperSize === sz &&
                                                styles.chipTextActive,
                                        ]}
                                    >
                                        {sz}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>
                    </View>

                    <View style={styles.optRow}>
                        <Text style={styles.optLabel}>Màu in</Text>
                        <View style={styles.rowWrap}>
                            <Pressable
                                onPress={() => setColor("BW")}
                                style={[
                                    styles.chip,
                                    color === "BW" && styles.chipActive,
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.chipText,
                                        color === "BW" && styles.chipTextActive,
                                    ]}
                                >
                                    Đen trắng
                                </Text>
                            </Pressable>
                            <Pressable
                                onPress={() => setColor("COLOR")}
                                style={[
                                    styles.chip,
                                    color === "COLOR" && styles.chipActive,
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.chipText,
                                        color === "COLOR" &&
                                            styles.chipTextActive,
                                    ]}
                                >
                                    In màu
                                </Text>
                            </Pressable>
                        </View>
                    </View>

                    <View style={styles.optRow}>
                        <Text style={styles.optLabel}>Số mặt</Text>
                        <View style={styles.rowWrap}>
                            <Pressable
                                onPress={() => setDuplex(false)}
                                style={[
                                    styles.chip,
                                    !duplex && styles.chipActive,
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.chipText,
                                        !duplex && styles.chipTextActive,
                                    ]}
                                >
                                    1 mặt
                                </Text>
                            </Pressable>
                            <Pressable
                                onPress={() => setDuplex(true)}
                                style={[
                                    styles.chip,
                                    duplex && styles.chipActive,
                                ]}
                            >
                                <Text
                                    style={[
                                        styles.chipText,
                                        duplex && styles.chipTextActive,
                                    ]}
                                >
                                    2 mặt
                                </Text>
                            </Pressable>
                        </View>
                    </View>

                    <View style={{ gap: 6, marginTop: 6 }}>
                        <Text style={styles.optLabel}>
                            Khoảng trang (để trống = in hết {file.page_count}{" "}
                            trang)
                        </Text>
                        <TextInput
                            value={pageRange}
                            onChangeText={setPageRange}
                            placeholder="Ví dụ: 1-3, 5"
                            style={styles.input}
                        />
                    </View>
                </View>

                <AppButton
                    title="Xem báo giá"
                    onPress={handleGetQuote}
                    loading={quoteMutation.isPending}
                />

                {quoteError && (
                    <Text style={styles.errorText}>{quoteError}</Text>
                )}

                {quoteMutation.isPending && <ActivityIndicator />}

                {quote && (
                    <View style={styles.card}>
                        <Text style={styles.sectionLabel}>
                            Báo giá (có hiệu lực 15 phút)
                        </Text>

                        <View style={styles.quoteRow}>
                            <Text style={styles.subText}>Số trang chọn</Text>
                            <Text style={styles.valText}>
                                {quote.pages_selected} trang
                            </Text>
                        </View>
                        <View style={styles.quoteRow}>
                            <Text style={styles.subText}>Tổng số tờ giấy</Text>
                            <Text style={styles.valText}>
                                {quote.sheets} tờ
                            </Text>
                        </View>
                        <View style={styles.quoteRow}>
                            <Text style={styles.subText}>Tờ miễn phí</Text>
                            <Text
                                style={[
                                    styles.valText,
                                    { color: colors.accent },
                                ]}
                            >
                                {quote.free_sheets} tờ
                            </Text>
                        </View>
                        <View style={styles.quoteRow}>
                            <Text style={styles.subText}>Tờ tính tiền</Text>
                            <Text style={styles.valText}>
                                {quote.paid_sheets} tờ ×{" "}
                                {formatMoney(quote.unit_price)}
                            </Text>
                        </View>

                        <View style={styles.divider} />

                        <View style={styles.quoteRow}>
                            <Text style={styles.totalLabel}>Tổng cần trả</Text>
                            <Text style={styles.totalValue}>
                                {quote.total === 0
                                    ? "Miễn phí (0đ)"
                                    : formatMoney(quote.total)}
                            </Text>
                        </View>

                        <Text style={styles.subText}>
                            Hết hạn báo giá:{" "}
                            {new Date(quote.expires_at).toLocaleTimeString()}
                        </Text>

                        {isQuoteExpired && (
                            <Text style={styles.errorText}>
                                Báo giá này đã hết hạn, bấm "Xem báo giá" để lấy
                                báo giá mới.
                            </Text>
                        )}

                        {env.dataMode === "mock" && !isQuoteExpired && (
                            <Pressable
                                onPress={() => {
                                    expireMockQuote(quote.quote_id);
                                    setQuote({
                                        ...quote,
                                        expires_at: new Date(
                                            Date.now() - 1000
                                        ).toISOString(),
                                    });
                                }}
                                style={styles.mockLinkBtn}
                            >
                                <Text style={styles.mockLinkText}>
                                    [Mock] Giả lập báo giá hết hạn
                                </Text>
                            </Pressable>
                        )}

                        {submitError && (
                            <Text style={styles.errorText}>{submitError}</Text>
                        )}

                        <View style={{ marginTop: 8 }}>
                            <AppButton
                                title={
                                    quote.total === 0
                                        ? "Gửi lệnh in miễn phí"
                                        : `Gửi lệnh & thanh toán ${formatMoney(
                                              quote.total
                                          )}`
                                }
                                onPress={handleSubmitJob}
                                loading={createJobMutation.isPending}
                                disabled={isQuoteExpired}
                            />
                        </View>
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
        paddingBottom: spacing.xl,
    },
    card: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: spacing.sm,
    },
    incidentBox: {
        backgroundColor: "#FEF3C7",
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 4,
    },
    incidentTitle: {
        fontWeight: "700",
        color: colors.warning,
        fontSize: fontSize.sm,
    },
    incidentText: {
        color: colors.warning,
        fontSize: fontSize.xs,
    },
    fileName: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    subText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    outlineBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.sm,
        paddingVertical: spacing.sm,
        marginTop: 4,
    },
    outlineBtnText: {
        color: colors.primary,
        fontWeight: "600",
        fontSize: fontSize.sm,
    },
    previewText: {
        fontSize: fontSize.xs,
        color: colors.info,
        marginTop: 4,
    },
    sectionLabel: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    optRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 4,
    },
    optLabel: {
        fontSize: fontSize.sm,
        color: colors.text,
        fontWeight: "500",
    },
    rowWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: spacing.sm,
    },
    chip: {
        paddingHorizontal: 12,
        paddingVertical: 7,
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
    stepper: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
    },
    stepBtn: {
        width: 34,
        height: 34,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.surfaceSecondary,
    },
    stepBtnText: {
        fontSize: fontSize.lg,
        fontWeight: "700",
        color: colors.primary,
    },
    copiesText: {
        fontSize: fontSize.md,
        fontWeight: "700",
        minWidth: 26,
        textAlign: "center",
    },
    input: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.sm,
        paddingHorizontal: spacing.sm,
        paddingVertical: 10,
        backgroundColor: colors.surface,
        fontSize: fontSize.sm,
        color: colors.text,
    },
    quoteRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
    },
    valText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    divider: {
        height: 1,
        backgroundColor: colors.border,
        marginVertical: 4,
    },
    totalLabel: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    totalValue: {
        fontSize: fontSize.lg,
        fontWeight: "700",
        color: colors.primary,
    },
    errorText: {
        color: colors.error,
        fontSize: fontSize.xs,
    },
    mockLinkBtn: {
        alignSelf: "flex-start",
        paddingVertical: 4,
    },
    mockLinkText: {
        fontSize: fontSize.xs,
        color: colors.accent,
        textDecorationLine: "underline",
    },
});
