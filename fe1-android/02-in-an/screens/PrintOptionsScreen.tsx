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
import { env } from "../../src/shared/config/env";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import { FileDocBadge } from "../components/JobCard";
import {
    useActiveIncident,
    useCampuses,
    useCreatePrintJob,
    usePrintQuote,
} from "../hooks/usePrinting";
import {
    formatMoney,
    getPrintError,
    getPrintErrorCode,
    makeIdemKey,
    openRealPdfPreview,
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
    const [editingRange, setEditingRange] = useState(false);

    const [quote, setQuote] = useState<PrintQuote | null>(null);
    const [quotedOptionKey, setQuotedOptionKey] = useState("");
    const [idemKey, setIdemKey] = useState("");
    const [quoteError, setQuoteError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [quoteRefreshTick, setQuoteRefreshTick] = useState(0);
    const [nowMs, setNowMs] = useState(() => Date.now());

    const [previewInfo, setPreviewInfo] = useState<string | null>(null);
    const [previewLoading, setPreviewLoading] = useState(false);

    const quoteMutation = usePrintQuote();
    const createJobMutation = useCreatePrintJob();

    const selectedCampusId = campusId || campuses[0]?.id || "";
    const incidentQuery = useActiveIncident(selectedCampusId);

    const currentOptionKey = JSON.stringify({
        fileId: file.id,
        campusId: selectedCampusId,
        copies,
        paperSize,
        color,
        duplex,
        pageRange: pageRange.trim(),
    });

    // cap nhat thoi gian thuc de nhan biet bao gia het han 15 phut
    useEffect(() => {
        const timer = setInterval(() => {
            setNowMs(Date.now());
        }, 10000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        if (!selectedCampusId) return;
        let cancelled = false;
        const targetKey = currentOptionKey;

        const timer = setTimeout(async () => {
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
                if (!cancelled) {
                    setQuote(res);
                    setQuotedOptionKey(targetKey);
                    setIdemKey(makeIdemKey());
                    setNowMs(Date.now());
                }
            } catch (err) {
                if (!cancelled) {
                    setQuote(null);
                    setQuotedOptionKey("");
                    setIdemKey("");
                    setQuoteError(getPrintError(err));
                }
            }
        }, 220);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [
        file.id,
        selectedCampusId,
        copies,
        paperSize,
        color,
        duplex,
        pageRange,
        quoteRefreshTick,
        currentOptionKey,
    ]);

    const remainingQuoteMins = quote
        ? Math.ceil((new Date(quote.expires_at).getTime() - nowMs) / 60000)
        : null;
    const isQuoteExpired =
        quote !== null && new Date(quote.expires_at).getTime() <= nowMs;
    const isOptionsChanging =
        Boolean(selectedCampusId) &&
        (quotedOptionKey !== currentOptionKey || quoteMutation.isPending);
    const isSubmitLocked =
        !quote ||
        isQuoteExpired ||
        isOptionsChanging ||
        Boolean(quoteError) ||
        createJobMutation.isPending;

    async function handlePreview() {
        setPreviewLoading(true);
        setPreviewInfo(null);
        try {
            await openRealPdfPreview(file.id);
            if (env.dataMode === "mock") {
                setPreviewInfo(
                    `Bản PDF đã sẵn sàng (${file.page_count ?? 1} trang).`
                );
            }
        } catch (err) {
            setPreviewInfo("Không xem trước được: " + getPrintError(err));
        } finally {
            setPreviewLoading(false);
        }
    }

    async function handleSubmitJob() {
        if (isSubmitLocked || !quote) return;
        if (new Date(quote.expires_at).getTime() <= Date.now()) {
            setQuote(null);
            setQuotedOptionKey("");
            setIdemKey("");
            setSubmitError(
                "Báo giá đã hết hạn 15 phút, đang tự cập nhật báo giá mới..."
            );
            setQuoteRefreshTick((t) => t + 1);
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
            const errCode = getPrintErrorCode(err);
            if (
                errCode === "QUOTE_EXPIRED" ||
                errCode === "QUOTE_STALE" ||
                errCode === "QUOTE_USED"
            ) {
                setQuote(null);
                setQuotedOptionKey("");
                setIdemKey("");
                setSubmitError(
                    getPrintError(err) + " Hệ thống đang tự lấy báo giá mới..."
                );
                setQuoteRefreshTick((t) => t + 1);
                return;
            }
            setSubmitError(getPrintError(err));
        }
    }

    const sizeLabel = (file.size_bytes / (1024 * 1024))
        .toFixed(1)
        .replace(".", ",");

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
                        <Text style={styles.title}>Tùy chọn in</Text>
                    </View>

                    {incidentQuery.data && (
                        <View style={styles.incidentBox}>
                            <Text style={styles.incidentTitle}>
                                Đang áp dụng chế độ in miễn phí do sự cố
                            </Text>
                            <Text style={styles.incidentText}>
                                {incidentQuery.data.reason} · Tối đa{" "}
                                {incidentQuery.data.per_user_sheet_limit}{" "}
                                tờ/người.
                            </Text>
                        </View>
                    )}

                    <View style={styles.previewCard}>
                        <View style={styles.fileTopRow}>
                            <FileDocBadge fileName={file.original_name} />

                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={styles.fileName} numberOfLines={1}>
                                    {file.original_name}
                                </Text>
                                <Text style={styles.fileSub}>
                                    {file.page_count ?? 0} trang · {sizeLabel}{" "}
                                    MB
                                </Text>
                            </View>

                            <Pressable
                                onPress={handlePreview}
                                disabled={previewLoading}
                                style={styles.previewLinkBtn}
                            >
                                <Text style={styles.previewLinkText}>
                                    {previewLoading ? "Đang mở..." : "Xem trước"}
                                </Text>
                            </Pressable>
                        </View>

                        <Pressable
                            onPress={handlePreview}
                            style={styles.previewStage}
                        >
                            <View style={styles.pageStackWrap}>
                                <View style={styles.pageBackLeft} />
                                <View style={styles.pageBackRight} />
                                <View style={styles.mockDocPage}>
                                    <View style={styles.docLineShort} />
                                    <View style={styles.docLineFull} />
                                    <View style={styles.docLineFull} />
                                    <View style={styles.docLineMed} />
                                    <View style={styles.docGap} />
                                    <View style={styles.docLineFull} />
                                    <View style={styles.docLineFull} />
                                    <View style={styles.docLineMed} />
                                    <View style={styles.docLineFull} />
                                    <View style={styles.docLineShort} />
                                </View>
                            </View>
                            <View style={styles.dotsRow}>
                                <View style={styles.dotActive} />
                                <View style={styles.dotInactive} />
                            </View>
                        </Pressable>

                        {previewInfo && (
                            <Text style={styles.previewNote}>
                                {previewInfo}
                            </Text>
                        )}
                    </View>

                    <View style={styles.optionsList}>
                        <View style={[styles.optRow, styles.rowDivider]}>
                            <View style={styles.optLabelWrap}>
                                <Ionicons
                                    name="document-outline"
                                    size={18}
                                    color={colors.text}
                                />
                                <Text style={styles.optLabel}>Khổ giấy</Text>
                            </View>
                            <View style={styles.segGroup}>
                                {(["A4", "A3"] as PaperSize[]).map((sz) => {
                                    const active = paperSize === sz;
                                    return (
                                        <Pressable
                                            key={sz}
                                            onPress={() => setPaperSize(sz)}
                                            style={[
                                                styles.segBtn,
                                                active && styles.segBtnActive,
                                            ]}
                                        >
                                            <Text
                                                style={[
                                                    styles.segText,
                                                    active &&
                                                        styles.segTextActive,
                                                ]}
                                            >
                                                {sz}
                                            </Text>
                                        </Pressable>
                                    );
                                })}
                            </View>
                        </View>

                        <View style={[styles.optRow, styles.rowDivider]}>
                            <View style={styles.optLabelWrap}>
                                <Ionicons
                                    name="water-outline"
                                    size={18}
                                    color={colors.text}
                                />
                                <Text style={styles.optLabel}>Màu</Text>
                            </View>
                            <View style={styles.segGroup}>
                                <Pressable
                                    onPress={() => setColor("BW")}
                                    style={[
                                        styles.segBtn,
                                        color === "BW" && styles.segBtnActive,
                                    ]}
                                >
                                    <Text
                                        style={[
                                            styles.segText,
                                            color === "BW" &&
                                                styles.segTextActive,
                                        ]}
                                    >
                                        Đen trắng
                                    </Text>
                                </Pressable>
                                <Pressable
                                    onPress={() => setColor("COLOR")}
                                    style={[
                                        styles.segBtn,
                                        color === "COLOR" &&
                                            styles.segBtnActive,
                                    ]}
                                >
                                    <Text
                                        style={[
                                            styles.segText,
                                            color === "COLOR" &&
                                                styles.segTextActive,
                                        ]}
                                    >
                                        In màu
                                    </Text>
                                </Pressable>
                            </View>
                        </View>

                        <View style={[styles.optRow, styles.rowDivider]}>
                            <View style={styles.optLabelWrap}>
                                <Ionicons
                                    name="layers-outline"
                                    size={18}
                                    color={colors.text}
                                />
                                <Text style={styles.optLabel}>Mặt giấy</Text>
                            </View>
                            <View style={styles.segGroup}>
                                <Pressable
                                    onPress={() => setDuplex(false)}
                                    style={[
                                        styles.segBtn,
                                        !duplex && styles.segBtnActive,
                                    ]}
                                >
                                    <Text
                                        style={[
                                            styles.segText,
                                            !duplex && styles.segTextActive,
                                        ]}
                                    >
                                        Một mặt
                                    </Text>
                                </Pressable>
                                <Pressable
                                    onPress={() => setDuplex(true)}
                                    style={[
                                        styles.segBtn,
                                        duplex && styles.segBtnActive,
                                    ]}
                                >
                                    <Text
                                        style={[
                                            styles.segText,
                                            duplex && styles.segTextActive,
                                        ]}
                                    >
                                        Hai mặt
                                    </Text>
                                </Pressable>
                            </View>
                        </View>

                        <View style={[styles.optRow, styles.rowDivider]}>
                            <View style={styles.optLabelWrap}>
                                <Ionicons
                                    name="copy-outline"
                                    size={18}
                                    color={colors.text}
                                />
                                <Text style={styles.optLabel}>Số bản</Text>
                            </View>
                            <View style={styles.stepperBox}>
                                <Pressable
                                    onPress={() =>
                                        setCopies((v) => Math.max(1, v - 1))
                                    }
                                    style={styles.stepBtn}
                                >
                                    <Ionicons
                                        name="remove"
                                        size={16}
                                        color={colors.text}
                                    />
                                </Pressable>
                                <Text style={styles.copiesNum}>{copies}</Text>
                                <Pressable
                                    onPress={() =>
                                        setCopies((v) => Math.min(100, v + 1))
                                    }
                                    style={styles.stepBtn}
                                >
                                    <Ionicons
                                        name="add"
                                        size={16}
                                        color={colors.text}
                                    />
                                </Pressable>
                            </View>
                        </View>

                        <Pressable
                            onPress={() => setEditingRange((v) => !v)}
                            style={[
                                styles.optRow,
                                campuses.length > 0 && styles.rowDivider,
                            ]}
                        >
                            <View style={styles.optLabelWrap}>
                                <Ionicons
                                    name="scan-outline"
                                    size={18}
                                    color={colors.text}
                                />
                                <Text style={styles.optLabel}>
                                    Phạm vi trang
                                </Text>
                            </View>
                            <View style={styles.rangeValueWrap}>
                                <Text style={styles.rangeValueText}>
                                    {pageRange.trim()
                                        ? pageRange.trim()
                                        : `Tất cả (1–${file.page_count ?? 1})`}
                                </Text>
                                <Ionicons
                                    name={
                                        editingRange
                                            ? "chevron-down"
                                            : "chevron-forward"
                                    }
                                    size={16}
                                    color={colors.textSecondary}
                                />
                            </View>
                        </Pressable>

                        {editingRange && (
                            <View style={styles.rangeInputWrap}>
                                <TextInput
                                    value={pageRange}
                                    onChangeText={setPageRange}
                                    placeholder={`Ví dụ: 1-3, 5 (để trống = tất cả ${
                                        file.page_count ?? 1
                                    } trang)`}
                                    placeholderTextColor={colors.textSecondary}
                                    style={styles.rangeInput}
                                />
                            </View>
                        )}

                        {campuses.length > 0 && (
                            <View style={styles.optRow}>
                                <View style={styles.optLabelWrap}>
                                    <Ionicons
                                        name="location-outline"
                                        size={18}
                                        color={colors.text}
                                    />
                                    <Text style={styles.optLabel}>Cơ sở</Text>
                                </View>
                                <View style={styles.segGroup}>
                                    {campuses.map((c) => {
                                        const active =
                                            c.id === selectedCampusId;
                                        return (
                                            <Pressable
                                                key={c.id}
                                                onPress={() =>
                                                    setCampusId(c.id)
                                                }
                                                style={[
                                                    styles.segBtnSmall,
                                                    active &&
                                                        styles.segBtnActive,
                                                ]}
                                            >
                                                <Text
                                                    style={[
                                                        styles.segText,
                                                        active &&
                                                            styles.segTextActive,
                                                    ]}
                                                >
                                                    {c.code}
                                                </Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                            </View>
                        )}
                    </View>

                    <View style={styles.costCard}>
                        <View style={styles.costHeader}>
                            <Text style={styles.costTitle}>Chi phí in</Text>
                            {isOptionsChanging && (
                                <ActivityIndicator
                                    size="small"
                                    color={colors.primary}
                                />
                            )}
                        </View>

                        {quoteError ? (
                            <View style={{ gap: 6 }}>
                                <Text style={styles.errorText}>
                                    {quoteError}
                                </Text>
                                <Pressable
                                    onPress={() =>
                                        setQuoteRefreshTick((t) => t + 1)
                                    }
                                >
                                    <Text style={styles.retryText}>
                                        Tính lại báo giá
                                    </Text>
                                </Pressable>
                            </View>
                        ) : quote && !isOptionsChanging ? (
                            <>
                                <View style={styles.costRow}>
                                    <Text style={styles.costLabel}>
                                        Tổng số tờ
                                    </Text>
                                    <Text style={styles.costVal}>
                                        {quote.sheets}
                                    </Text>
                                </View>
                                <View style={styles.costRow}>
                                    <Text style={styles.costLabel}>
                                        {quote.incident_mode
                                            ? "Miễn phí sự cố"
                                            : "Miễn phí"}
                                    </Text>
                                    <Text style={styles.costVal}>
                                        {quote.incident_mode
                                            ? `${quote.sheets} tờ`
                                            : `${quote.free_sheets} tờ`}
                                    </Text>
                                </View>
                                <View style={styles.costRow}>
                                    <Text style={styles.costLabel}>
                                        Tính tiền
                                    </Text>
                                    <Text style={styles.costVal}>
                                        {quote.paid_sheets} tờ ×{" "}
                                        {formatMoney(quote.unit_price)}
                                    </Text>
                                </View>

                                <View style={styles.costDivider} />

                                <View style={styles.costRow}>
                                    <Text style={styles.totalLabel}>
                                        Cần thanh toán
                                    </Text>
                                    <Text style={styles.totalValue}>
                                        {quote.total === 0
                                            ? "0đ"
                                            : formatMoney(quote.total)}
                                    </Text>
                                </View>
                            </>
                        ) : (
                            <Text style={styles.fileSub}>
                                Đang cập nhật báo giá theo tùy chọn mới…
                            </Text>
                        )}
                    </View>

                    <View style={styles.validityRow}>
                        <Ionicons
                            name="information-circle-outline"
                            size={16}
                            color={
                                isQuoteExpired
                                    ? colors.error
                                    : colors.textSecondary
                            }
                        />
                        <Text
                            style={[
                                styles.validityText,
                                isQuoteExpired && { color: colors.error },
                            ]}
                        >
                            {isQuoteExpired
                                ? "Báo giá đã hết hạn 15 phút."
                                : remainingQuoteMins !== null &&
                                  remainingQuoteMins > 0
                                ? `Báo giá có hiệu lực (còn khoảng ${remainingQuoteMins} phút)`
                                : "Báo giá có hiệu lực 15 phút"}
                        </Text>
                        {isQuoteExpired && (
                            <Pressable
                                onPress={() =>
                                    setQuoteRefreshTick((t) => t + 1)
                                }
                            >
                                <Text style={styles.retryText}>Cập nhật</Text>
                            </Pressable>
                        )}
                    </View>

                    {submitError && (
                        <Text style={styles.errorText}>{submitError}</Text>
                    )}

                    <Pressable
                        onPress={handleSubmitJob}
                        disabled={isSubmitLocked}
                        style={({ pressed }) => [
                            styles.submitBtn,
                            (isSubmitLocked || pressed) && { opacity: 0.6 },
                        ]}
                    >
                        {createJobMutation.isPending ? (
                            <ActivityIndicator color={colors.surface} />
                        ) : (
                            <>
                                <Text style={styles.submitBtnText}>
                                    {isOptionsChanging
                                        ? "Đang cập nhật báo giá..."
                                        : quote && quote.total === 0
                                        ? "Gửi lệnh in miễn phí"
                                        : "Tiếp tục thanh toán"}
                                </Text>
                                {!isOptionsChanging && (
                                    <Ionicons
                                        name="arrow-forward"
                                        size={18}
                                        color={colors.surface}
                                    />
                                )}
                            </>
                        )}
                    </Pressable>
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
    incidentBox: {
        backgroundColor: `${colors.warning}1A`,
        borderWidth: 1,
        borderColor: `${colors.warning}40`,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 2,
    },
    incidentTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.warning,
    },
    incidentText: {
        fontSize: fontSize.xs,
        color: colors.warning,
    },
    previewCard: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg + 2,
        overflow: "hidden",
        borderWidth: 1,
        borderColor: colors.border,
    },
    fileTopRow: {
        flexDirection: "row",
        alignItems: "center",
        padding: 12,
        gap: 10,
    },
    fileName: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
    },
    fileSub: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    previewLinkBtn: {
        paddingHorizontal: 8,
        paddingVertical: 6,
    },
    previewLinkText: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.primary,
    },
    previewStage: {
        backgroundColor: `${colors.primary}12`,
        paddingVertical: 20,
        alignItems: "center",
        gap: 12,
    },
    pageStackWrap: {
        position: "relative",
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 8,
    },
    pageBackLeft: {
        position: "absolute",
        left: 2,
        top: 6,
        width: 112,
        height: 142,
        backgroundColor: `${colors.surface}99`,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: colors.border,
    },
    pageBackRight: {
        position: "absolute",
        right: 2,
        top: 6,
        width: 112,
        height: 142,
        backgroundColor: `${colors.surface}99`,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: colors.border,
    },
    mockDocPage: {
        width: 116,
        height: 148,
        backgroundColor: colors.surface,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 13,
        gap: 6,
    },
    docLineShort: {
        height: 4,
        width: "48%",
        backgroundColor: colors.border,
        borderRadius: 2,
    },
    docLineMed: {
        height: 4,
        width: "75%",
        backgroundColor: colors.border,
        borderRadius: 2,
    },
    docLineFull: {
        height: 4,
        width: "100%",
        backgroundColor: colors.border,
        borderRadius: 2,
    },
    docGap: {
        height: 4,
    },
    dotsRow: {
        flexDirection: "row",
        gap: 6,
    },
    dotActive: {
        width: 7,
        height: 7,
        borderRadius: 4,
        backgroundColor: colors.primary,
    },
    dotInactive: {
        width: 7,
        height: 7,
        borderRadius: 4,
        backgroundColor: `${colors.primary}35`,
    },
    previewNote: {
        fontSize: fontSize.xs,
        color: colors.primary,
        paddingHorizontal: 12,
        paddingVertical: 8,
    },
    optionsList: {
        paddingHorizontal: 2,
    },
    optRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 12,
        gap: spacing.sm,
    },
    rowDivider: {
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },
    optLabelWrap: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
    },
    optLabel: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    segGroup: {
        flexDirection: "row",
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.full,
        padding: 3,
        gap: 2,
    },
    segBtn: {
        paddingHorizontal: 14,
        paddingVertical: 6,
        borderRadius: radius.full,
        minWidth: 78,
        alignItems: "center",
    },
    segBtnSmall: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: radius.full,
        alignItems: "center",
    },
    segBtnActive: {
        backgroundColor: colors.primary,
    },
    segText: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.textSecondary,
    },
    segTextActive: {
        color: colors.surface,
    },
    stepperBox: {
        flexDirection: "row",
        alignItems: "center",
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.full,
        backgroundColor: colors.surface,
        paddingHorizontal: 5,
        paddingVertical: 3,
        gap: 18,
    },
    stepBtn: {
        width: 28,
        height: 28,
        borderRadius: 14,
        backgroundColor: colors.surfaceSecondary,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: "center",
        justifyContent: "center",
    },
    copiesNum: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
        minWidth: 20,
        textAlign: "center",
    },
    rangeValueWrap: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
    },
    rangeValueText: {
        fontSize: fontSize.sm,
        color: colors.text,
        fontWeight: "500",
    },
    rangeInputWrap: {
        paddingBottom: 12,
    },
    rangeInput: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.sm,
        paddingHorizontal: 12,
        paddingVertical: 9,
        fontSize: fontSize.sm,
        color: colors.text,
        backgroundColor: colors.surface,
    },
    costCard: {
        backgroundColor: `${colors.primary}12`,
        borderRadius: radius.lg + 2,
        padding: 18,
        gap: 8,
    },
    costHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    costTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    costRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
    },
    costLabel: {
        fontSize: fontSize.sm,
        color: colors.textSecondary,
    },
    costVal: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    costDivider: {
        height: 1,
        backgroundColor: `${colors.primary}20`,
        marginVertical: 4,
    },
    totalLabel: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    totalValue: {
        fontSize: 24,
        fontWeight: "800",
        color: colors.primary,
    },
    validityRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    validityText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    retryText: {
        fontSize: fontSize.xs,
        fontWeight: "700",
        color: colors.primary,
    },
    errorText: {
        fontSize: fontSize.xs,
        color: colors.error,
    },
    submitBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
        backgroundColor: colors.primary,
        borderRadius: radius.lg,
        paddingVertical: 16,
    },
    submitBtnText: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.surface,
    },
});
