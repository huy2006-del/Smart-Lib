import { useEffect, useState } from "react";
import {
    ActivityIndicator,
    BackHandler,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import { env } from "../../src/shared/config/env";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import JobCard from "../components/JobCard";
import {
    useActiveIncident,
    useCampuses,
    useFreeQuota,
    useMyPrintJobs,
    useUploadPrintFile,
} from "../hooks/usePrinting";
import { sampleFiles } from "../mocks/printing.mock";
import { getPrintError } from "../services/printing.service";
import { usePrintState } from "../state/usePrintState";
import type { LocalPickFile, PrintFileSource } from "../types/printing";
import PrintJobDetailScreen from "./PrintJobDetailScreen";
import PrintOptionsScreen from "./PrintOptionsScreen";
import QrReleaseScreen from "./QrReleaseScreen";
import ReportIncidentScreen from "./ReportIncidentScreen";

const FILTER_TABS = [
    { key: "ALL", label: "Tất cả" },
    { key: "AWAITING_PAYMENT", label: "Chờ thanh toán" },
    { key: "HELD", label: "Chờ in" },
    { key: "COMPLETED", label: "Đã in" },
];

function formatQuotaMonth(yearMonth: string) {
    const parts = yearMonth.split("-");
    if (parts.length === 2) {
        return `${parts[1]}/${parts[0]}`;
    }
    return yearMonth;
}

function PrinterIllustration() {
    return (
        <View style={styles.artWrap}>
            <View style={styles.artHalo} />
            <Ionicons
                name="sparkles"
                size={14}
                color={colors.primary}
                style={styles.artSparkle}
            />
            <View style={styles.artPaperTop}>
                <View style={styles.artLine} />
                <View style={styles.artLineShort} />
                <View style={styles.artLine} />
            </View>
            <View style={styles.artPrinterBody}>
                <View style={styles.artPrinterTop} />
                <View style={styles.artPrinterFront}>
                    <View style={styles.artLed} />
                    <View style={styles.artSlot} />
                </View>
            </View>
            <View style={styles.artPaperBottom}>
                <View style={styles.artLine} />
                <View style={styles.artLineShort} />
            </View>
        </View>
    );
}

export default function PrintingScreen() {
    const nav = usePrintState();

    const [filterStatus, setFilterStatus] = useState("ALL");
    const [pickerSource, setPickerSource] = useState<PrintFileSource | null>(
        null
    );
    const [uploadStep, setUploadStep] = useState("");
    const [uploadErr, setUploadErr] = useState<string | null>(null);

    const campusesQuery = useCampuses();
    const defaultCampusId = campusesQuery.data?.[0]?.id ?? "";
    const incidentQuery = useActiveIncident(defaultCampusId);
    const quotaQuery = useFreeQuota();
    const jobsQuery = useMyPrintJobs(
        filterStatus === "ALL" ? undefined : filterStatus
    );
    const uploadMutation = useUploadPrintFile();

    useEffect(() => {
        const sub = BackHandler.addEventListener("hardwareBackPress", () => {
            if (nav.screen !== "home") {
                nav.goHome();
                return true;
            }
            return false;
        });
        return () => sub.remove();
    }, [nav]);

    async function handleUploadSelected(file: LocalPickFile) {
        if (uploadMutation.isPending) return;
        setUploadErr(null);
        setUploadStep("Đang kiểm tra tài liệu...");
        try {
            const res = await uploadMutation.mutateAsync({
                file,
                onStep: (text) => setUploadStep(text),
            });
            setPickerSource(null);
            if (res.status === "READY") {
                nav.openOptions(res);
            } else {
                setUploadErr("Tài liệu không hợp lệ, vui lòng chọn tệp khác.");
            }
        } catch (err) {
            setUploadErr(getPrintError(err));
        } finally {
            setUploadStep("");
        }
    }

    function handlePickSource(source: PrintFileSource) {
        setUploadErr(null);

        if (
            Platform.OS === "web" &&
            source !== "GOOGLE_DRIVE" &&
            env.dataMode === "api"
        ) {
            const input = document.createElement("input");
            input.type = "file";
            input.accept =
                source === "CAMERA"
                    ? "image/jpeg,image/png"
                    : ".pdf,.doc,.docx,.jpg,.jpeg,.png";
            input.onchange = () => {
                const picked = input.files?.[0];
                if (!picked) return;
                handleUploadSelected({
                    name: picked.name,
                    type: picked.type || "application/octet-stream",
                    size: picked.size,
                    source,
                    blob: picked,
                });
            };
            input.click();
            return;
        }

        if (env.dataMode === "mock") {
            setPickerSource((prev) => (prev === source ? null : source));
            return;
        }

        if (source === "GOOGLE_DRIVE") {
            setUploadErr("Tính năng chọn tệp từ Google Drive đang được cập nhật.");
            return;
        }

        setUploadErr("Tính năng chọn tệp trên thiết bị đang chờ bản cập nhật mới.");
    }

    if (nav.screen === "options" && nav.selectedFile) {
        return (
            <PrintOptionsScreen
                file={nav.selectedFile}
                onBack={nav.goHome}
                onJobCreated={(job) => nav.openJobDetail(job)}
            />
        );
    }

    if (nav.screen === "detail" && nav.selectedJobId) {
        return (
            <PrintJobDetailScreen
                jobId={nav.selectedJobId}
                paymentFromCreate={nav.pendingPayment}
                onBack={nav.goHome}
                onOpenQr={(jobId) => nav.openQr(jobId)}
                onOpenIncident={(job) => nav.openIncident(job)}
            />
        );
    }

    if (nav.screen === "qr") {
        return (
            <QrReleaseScreen
                preselectedJobId={nav.selectedJobId}
                onBack={nav.goHome}
            />
        );
    }

    if (nav.screen === "incident" && nav.selectedJobId) {
        return (
            <ReportIncidentScreen
                jobId={nav.selectedJobId}
                jobCode={nav.selectedJobCode}
                paymentRef={nav.selectedPaymentRef}
                onBack={nav.goHome}
            />
        );
    }

    const quota = quotaQuery.data;
    const quotaPercent =
        quota && quota.granted > 0
            ? Math.min(100, Math.round((quota.remaining / quota.granted) * 100))
            : 0;

    const pickerFiles = sampleFiles.filter((sf) => {
        if (
            sf.mockReject ||
            sf.size > 50 * 1024 * 1024 ||
            sf.type === "application/zip"
        ) {
            return false;
        }
        return pickerSource ? sf.source === pickerSource : true;
    });

    const jobs = jobsQuery.data ?? [];

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator={false}
            >
                <View style={styles.frame}>
                    <View style={styles.brandRow}>
                        <Text style={styles.brandText}>Smart-Lib UTH</Text>
                        <Pressable
                            onPress={() => nav.openQr()}
                            style={({ pressed }) => [
                                styles.qrIconBtn,
                                pressed && { opacity: 0.7 },
                            ]}
                        >
                            <Ionicons
                                name="scan-outline"
                                size={24}
                                color={colors.primary}
                            />
                            <Text style={styles.qrIconLabel}>Quét QR</Text>
                        </Pressable>
                    </View>

                    <View style={styles.titleWrap}>
                        <Text style={styles.title}>In ấn</Text>
                        <Text style={styles.subtitle}>
                            In tài liệu tại thư viện, nhanh chóng và tiện lợi.
                        </Text>
                    </View>

                    {incidentQuery.data && (
                        <View style={styles.incidentBanner}>
                            <Ionicons
                                name="warning-outline"
                                size={18}
                                color={colors.warning}
                            />
                            <View style={{ flex: 1 }}>
                                <Text style={styles.incidentTitle}>
                                    Đang bật chế độ in miễn phí do sự cố
                                </Text>
                                <Text style={styles.incidentDesc}>
                                    {incidentQuery.data.reason} (tối đa{" "}
                                    {incidentQuery.data.per_user_sheet_limit}{" "}
                                    tờ).
                                </Text>
                            </View>
                        </View>
                    )}

                    {quota && (
                        <View style={styles.quotaCard}>
                            <View style={styles.quotaLeft}>
                                <View style={styles.quotaTopRow}>
                                    <Text style={styles.quotaLabel}>
                                        Tờ miễn phí còn lại
                                    </Text>
                                    <View style={styles.monthPill}>
                                        <Text style={styles.monthPillText}>
                                            {formatQuotaMonth(quota.year_month)}
                                        </Text>
                                    </View>
                                </View>

                                <View style={styles.quotaCountRow}>
                                    <Text style={styles.quotaBigNum}>
                                        {quota.remaining}
                                    </Text>
                                    <Text style={styles.quotaTotalNum}>
                                        /{quota.granted}
                                    </Text>
                                </View>

                                <View style={styles.progressTrack}>
                                    <View
                                        style={[
                                            styles.progressFill,
                                            { width: `${quotaPercent}%` },
                                        ]}
                                    />
                                </View>

                                <Text style={styles.quotaSub}>
                                    Đã dùng {quota.used} · Đang giữ {quota.held}
                                </Text>
                            </View>

                            <PrinterIllustration />
                        </View>
                    )}

                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Tạo lệnh in</Text>

                        <Pressable
                            onPress={() => handlePickSource("UPLOAD")}
                            disabled={uploadMutation.isPending}
                            style={({ pressed }) => [
                                styles.primaryUploadBtn,
                                (pressed || uploadMutation.isPending) && {
                                    opacity: 0.85,
                                },
                            ]}
                        >
                            <Ionicons
                                name="share-outline"
                                size={20}
                                color={colors.surface}
                            />
                            <Text style={styles.primaryUploadText}>
                                Chọn tệp trên máy
                            </Text>
                        </Pressable>

                        <View style={styles.secondaryUploadRow}>
                            <Pressable
                                onPress={() => handlePickSource("CAMERA")}
                                disabled={uploadMutation.isPending}
                                style={({ pressed }) => [
                                    styles.secondaryUploadBtn,
                                    pressed && styles.pressedSurface,
                                ]}
                            >
                                <Ionicons
                                    name="image-outline"
                                    size={20}
                                    color={colors.primary}
                                />
                                <Text style={styles.secondaryUploadText}>
                                    Ảnh
                                </Text>
                            </Pressable>

                            <Pressable
                                onPress={() => handlePickSource("GOOGLE_DRIVE")}
                                disabled={uploadMutation.isPending}
                                style={({ pressed }) => [
                                    styles.secondaryUploadBtn,
                                    pressed && styles.pressedSurface,
                                ]}
                            >
                                <Ionicons
                                    name="logo-google"
                                    size={18}
                                    color={colors.primary}
                                />
                                <Text style={styles.secondaryUploadText}>
                                    Google Drive
                                </Text>
                            </Pressable>
                        </View>

                        <Text style={styles.uploadNote}>
                            PDF, Word, JPG, PNG · Tối đa 50 MB
                        </Text>

                        {pickerSource && pickerFiles.length > 0 && (
                            <View style={styles.pickerCard}>
                                <View style={styles.pickerHeader}>
                                    <Text style={styles.pickerTitle}>
                                        {pickerSource === "CAMERA"
                                            ? "Chọn ảnh để in"
                                            : pickerSource === "GOOGLE_DRIVE"
                                            ? "Chọn tệp từ Google Drive"
                                            : "Chọn tài liệu trên máy"}
                                    </Text>
                                    <Pressable
                                        onPress={() => setPickerSource(null)}
                                    >
                                        <Ionicons
                                            name="close"
                                            size={18}
                                            color={colors.textSecondary}
                                        />
                                    </Pressable>
                                </View>

                                {pickerFiles.map((sf) => (
                                    <Pressable
                                        key={sf.name}
                                        onPress={() => handleUploadSelected(sf)}
                                        style={({ pressed }) => [
                                            styles.pickerItem,
                                            pressed && styles.pressedSurface,
                                        ]}
                                    >
                                        <Ionicons
                                            name="document-text-outline"
                                            size={18}
                                            color={colors.primary}
                                        />
                                        <View style={{ flex: 1 }}>
                                            <Text
                                                style={styles.pickerItemName}
                                                numberOfLines={1}
                                            >
                                                {sf.name}
                                            </Text>
                                            <Text style={styles.pickerItemSub}>
                                                {(sf.size / (1024 * 1024))
                                                    .toFixed(1)
                                                    .replace(".", ",")}{" "}
                                                MB
                                                {sf.mockPages
                                                    ? ` · ${sf.mockPages} trang`
                                                    : ""}
                                            </Text>
                                        </View>
                                        <Ionicons
                                            name="chevron-forward"
                                            size={16}
                                            color={colors.textSecondary}
                                        />
                                    </Pressable>
                                ))}
                            </View>
                        )}

                        {uploadMutation.isPending && (
                            <View style={styles.statusRow}>
                                <ActivityIndicator
                                    size="small"
                                    color={colors.primary}
                                />
                                <Text style={styles.statusText}>
                                    {uploadStep}
                                </Text>
                            </View>
                        )}

                        {uploadErr && (
                            <Text style={styles.errorText}>{uploadErr}</Text>
                        )}
                    </View>

                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Lệnh in của tôi</Text>

                        <View style={styles.filterBar}>
                            {FILTER_TABS.map((tab) => {
                                const active = filterStatus === tab.key;
                                return (
                                    <Pressable
                                        key={tab.key}
                                        onPress={() => setFilterStatus(tab.key)}
                                        style={[
                                            styles.filterPill,
                                            active && styles.filterPillActive,
                                        ]}
                                    >
                                        <Text
                                            style={[
                                                styles.filterPillText,
                                                active &&
                                                    styles.filterPillTextActive,
                                            ]}
                                            numberOfLines={1}
                                        >
                                            {tab.label}
                                        </Text>
                                    </Pressable>
                                );
                            })}
                        </View>

                        {jobsQuery.isPending && (
                            <View style={styles.centerBox}>
                                <ActivityIndicator color={colors.primary} />
                            </View>
                        )}

                        {jobsQuery.error && (
                            <View style={styles.emptyCard}>
                                <Text style={styles.errorText}>
                                    {getPrintError(jobsQuery.error)}
                                </Text>
                                <Pressable
                                    onPress={() => jobsQuery.refetch()}
                                    style={styles.retryLink}
                                >
                                    <Text style={styles.retryLinkText}>
                                        Thử lại
                                    </Text>
                                </Pressable>
                            </View>
                        )}

                        {!jobsQuery.isPending &&
                            !jobsQuery.error &&
                            jobs.length === 0 && (
                                <View style={styles.emptyCard}>
                                    <Text style={styles.emptyText}>
                                        Chưa có lệnh in nào trong mục này.
                                    </Text>
                                </View>
                            )}

                        {!jobsQuery.isPending &&
                            !jobsQuery.error &&
                            jobs.length > 0 && (
                                <View style={styles.listWrap}>
                                    {jobs.map((job, index) => (
                                        <JobCard
                                            key={job.id}
                                            job={job}
                                            isLast={index === jobs.length - 1}
                                            onPress={() =>
                                                nav.openJobDetail(job)
                                            }
                                        />
                                    ))}
                                </View>
                            )}
                    </View>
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
        gap: 18,
    },
    brandRow: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    brandText: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.primary,
    },
    qrIconBtn: {
        alignItems: "center",
        gap: 2,
    },
    qrIconLabel: {
        fontSize: 11,
        fontWeight: "600",
        color: colors.text,
    },
    titleWrap: {
        gap: 4,
        marginTop: -8,
    },
    title: {
        fontSize: fontSize.hero - 2,
        fontWeight: "800",
        color: colors.text,
    },
    subtitle: {
        fontSize: fontSize.sm,
        color: colors.textSecondary,
    },
    incidentBanner: {
        flexDirection: "row",
        gap: spacing.sm,
        backgroundColor: `${colors.warning}1A`,
        borderWidth: 1,
        borderColor: `${colors.warning}40`,
        borderRadius: radius.md,
        padding: spacing.md,
    },
    incidentTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.warning,
    },
    incidentDesc: {
        fontSize: fontSize.xs,
        color: colors.warning,
        marginTop: 2,
    },
    quotaCard: {
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: `${colors.primary}14`,
        borderRadius: radius.xl - 4,
        padding: 18,
        gap: 12,
        overflow: "hidden",
    },
    quotaLeft: {
        flex: 1,
        gap: 8,
    },
    quotaTopRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        flexWrap: "wrap",
    },
    quotaLabel: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    monthPill: {
        backgroundColor: colors.surface,
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: radius.full,
    },
    monthPillText: {
        fontSize: 11,
        fontWeight: "600",
        color: colors.textSecondary,
    },
    quotaCountRow: {
        flexDirection: "row",
        alignItems: "baseline",
    },
    quotaBigNum: {
        fontSize: 44,
        fontWeight: "800",
        color: colors.primary,
        lineHeight: 48,
    },
    quotaTotalNum: {
        fontSize: 32,
        fontWeight: "500",
        color: colors.text,
    },
    progressTrack: {
        height: 9,
        borderRadius: radius.full,
        backgroundColor: `${colors.primary}20`,
        overflow: "hidden",
        maxWidth: 190,
    },
    progressFill: {
        height: "100%",
        borderRadius: radius.full,
        backgroundColor: colors.primary,
    },
    quotaSub: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    // hinh may in toi gian dung mau theme chung
    artWrap: {
        width: 108,
        height: 112,
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
    },
    artHalo: {
        position: "absolute",
        width: 96,
        height: 96,
        borderRadius: 48,
        backgroundColor: `${colors.primary}16`,
    },
    artSparkle: {
        position: "absolute",
        top: 2,
        right: 4,
    },
    artPaperTop: {
        width: 44,
        height: 26,
        backgroundColor: colors.surface,
        borderTopLeftRadius: 4,
        borderTopRightRadius: 4,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 5,
        gap: 4,
        marginBottom: -4,
        zIndex: 1,
    },
    artPrinterBody: {
        width: 82,
        height: 44,
        borderRadius: 10,
        backgroundColor: colors.surface,
        borderWidth: 1.5,
        borderColor: colors.primary,
        overflow: "hidden",
        zIndex: 2,
    },
    artPrinterTop: {
        height: 12,
        backgroundColor: colors.primary,
    },
    artPrinterFront: {
        flex: 1,
        paddingHorizontal: 8,
        paddingVertical: 6,
        justifyContent: "space-between",
    },
    artLed: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: colors.success,
        alignSelf: "flex-end",
    },
    artSlot: {
        height: 5,
        borderRadius: 3,
        backgroundColor: colors.primaryDark,
        marginHorizontal: 6,
    },
    artPaperBottom: {
        width: 50,
        height: 22,
        backgroundColor: colors.surface,
        borderBottomLeftRadius: 4,
        borderBottomRightRadius: 4,
        borderWidth: 1,
        borderColor: colors.border,
        padding: 5,
        gap: 4,
        marginTop: -6,
        zIndex: 3,
    },
    artLine: {
        height: 2.5,
        width: "100%",
        backgroundColor: colors.border,
        borderRadius: 2,
    },
    artLineShort: {
        height: 2.5,
        width: "65%",
        backgroundColor: colors.border,
        borderRadius: 2,
    },
    section: {
        gap: 11,
    },
    sectionTitle: {
        fontSize: fontSize.lg,
        fontWeight: "700",
        color: colors.text,
    },
    primaryUploadBtn: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
        backgroundColor: colors.primary,
        borderRadius: radius.lg,
        paddingVertical: 15,
    },
    primaryUploadText: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.surface,
    },
    secondaryUploadRow: {
        flexDirection: "row",
        gap: 10,
    },
    secondaryUploadBtn: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md + 2,
        paddingVertical: 13,
    },
    secondaryUploadText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    pressedSurface: {
        backgroundColor: colors.surfaceSecondary,
    },
    uploadNote: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        textAlign: "center",
    },
    pickerCard: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: spacing.sm,
        gap: 6,
    },
    pickerHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 4,
        paddingBottom: 4,
    },
    pickerTitle: {
        fontSize: fontSize.xs,
        fontWeight: "700",
        color: colors.primary,
    },
    pickerItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 10,
        borderRadius: radius.sm,
        backgroundColor: colors.surfaceSecondary,
    },
    pickerItemName: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    pickerItemSub: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    statusRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
    },
    statusText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    filterBar: {
        flexDirection: "row",
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md + 2,
        padding: 4,
        gap: 4,
    },
    filterPill: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: 8,
        paddingHorizontal: 4,
        borderRadius: radius.md,
    },
    filterPillActive: {
        backgroundColor: `${colors.primary}1C`,
    },
    filterPillText: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.textSecondary,
    },
    filterPillTextActive: {
        color: colors.primary,
        fontWeight: "700",
    },
    listWrap: {
        paddingHorizontal: 2,
    },
    centerBox: {
        paddingVertical: spacing.lg,
        alignItems: "center",
    },
    emptyCard: {
        paddingVertical: spacing.md,
        gap: spacing.xs,
    },
    emptyText: {
        fontSize: fontSize.sm,
        color: colors.textSecondary,
        textAlign: "center",
    },
    errorText: {
        fontSize: fontSize.xs,
        color: colors.error,
    },
    retryLink: {
        alignSelf: "flex-start",
        paddingVertical: 4,
    },
    retryLinkText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.primary,
    },
});
