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
import { useQueryClient } from "@tanstack/react-query";
import AppButton from "../../src/shared/components/AppButton";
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
import {
    mockIncidentEnabled,
    mockWifiOk,
    sampleFiles,
    setMockIncidentEnabled,
    setMockWifiOk,
} from "../mocks/printing.mock";
import { getPrintError } from "../services/printing.service";
import { usePrintState } from "../state/usePrintState";
import type {
    LocalPickFile,
    PrintFile,
    PrintFileSource,
} from "../types/printing";
import PrintJobDetailScreen from "./PrintJobDetailScreen";
import PrintOptionsScreen from "./PrintOptionsScreen";
import QrReleaseScreen from "./QrReleaseScreen";
import ReportIncidentScreen from "./ReportIncidentScreen";

const FILTER_TABS = [
    { key: "ALL", label: "Tất cả" },
    { key: "AWAITING_PAYMENT", label: "Chờ trả tiền" },
    { key: "HELD", label: "Chờ nhả" },
    { key: "COMPLETED", label: "Đã in" },
];

export default function PrintingScreen() {
    const queryClient = useQueryClient();
    const nav = usePrintState();

    const [filterStatus, setFilterStatus] = useState("ALL");
    const [showSamples, setShowSamples] = useState(false);
    const [uploadStep, setUploadStep] = useState("");
    const [uploadErr, setUploadErr] = useState<string | null>(null);
    const [uploadedFile, setUploadedFile] = useState<PrintFile | null>(null);

    const [mockIncident, setMockIncident] = useState(mockIncidentEnabled);
    const [mockWifi, setMockWifi] = useState(mockWifiOk);

    const campusesQuery = useCampuses();
    const defaultCampusId = campusesQuery.data?.[0]?.id ?? "";
    const incidentQuery = useActiveIncident(defaultCampusId);
    const quotaQuery = useFreeQuota();
    const jobsQuery = useMyPrintJobs(
        filterStatus === "ALL" ? undefined : filterStatus
    );
    const uploadMutation = useUploadPrintFile();

    // nut back tren android khi dang o man con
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
        setUploadedFile(null);
        setUploadStep("Đang kiểm tra file...");
        try {
            const res = await uploadMutation.mutateAsync({
                file,
                onStep: (text) => setUploadStep(text),
            });
            setUploadedFile(res);
            setShowSamples(false);
        } catch (err) {
            setUploadErr(getPrintError(err));
        } finally {
            setUploadStep("");
        }
    }

    function handlePickSource(source: PrintFileSource) {
        setUploadErr(null);

        // tren web cho phep mo file input that
        if (Platform.OS === "web" && source !== "GOOGLE_DRIVE" && env.dataMode === "api") {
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
            setShowSamples((prev) => !prev);
            return;
        }

        if (source === "GOOGLE_DRIVE") {
            setUploadErr(
                "Tích hợp Google Drive đang chờ cấu hình OAuth từ BE1."
            );
            return;
        }

        setUploadErr(
            "Chưa cài expo-document-picker trên Expo Go (chờ nhóm trưởng duyệt dependency)."
        );
    }

    async function toggleMockIncident() {
        const next = !mockIncident;
        setMockIncident(next);
        setMockIncidentEnabled(next);
        await queryClient.invalidateQueries({
            queryKey: ["printing", "incident"],
        });
    }

    async function toggleMockWifi() {
        const next = !mockWifi;
        setMockWifi(next);
        setMockWifiOk(next);
        await queryClient.invalidateQueries({
            queryKey: ["printing", "wifi-campus"],
        });
    }

    if (nav.screen === "options" && nav.selectedFile) {
        return (
            <PrintOptionsScreen
                file={nav.selectedFile}
                onBack={nav.goHome}
                onJobCreated={(job) => {
                    setUploadedFile(null);
                    nav.openJobDetail(job);
                }}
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

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView contentContainerStyle={styles.body}>
                <View style={styles.topHeader}>
                    <Text style={styles.title}>In ấn</Text>
                    <Pressable
                        onPress={() => nav.openQr()}
                        style={styles.qrTopBtn}
                    >
                        <Ionicons
                            name="qr-code-outline"
                            size={18}
                            color={colors.surface}
                        />
                        <Text style={styles.qrTopBtnText}>Quét QR máy</Text>
                    </Pressable>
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
                                Đang bật chế độ in miễn phí sự cố
                            </Text>
                            <Text style={styles.incidentDesc}>
                                {incidentQuery.data.reason} (tối đa{" "}
                                {incidentQuery.data.per_user_sheet_limit} tờ).
                            </Text>
                        </View>
                    </View>
                )}

                {quotaQuery.data && (
                    <View style={styles.quotaCard}>
                        <View>
                            <Text style={styles.quotaTitle}>
                                Tờ miễn phí tháng {quotaQuery.data.year_month}
                            </Text>
                            <Text style={styles.subText}>
                                Đã dùng {quotaQuery.data.used} · Đang giữ{" "}
                                {quotaQuery.data.held}
                            </Text>
                        </View>
                        <Text style={styles.quotaNum}>
                            {quotaQuery.data.remaining}/{quotaQuery.data.granted}{" "}
                            tờ
                        </Text>
                    </View>
                )}

                <View style={styles.card}>
                    <Text style={styles.sectionTitle}>
                        Tải tài liệu lên (UC-11)
                    </Text>
                    <Text style={styles.subText}>
                        Hỗ trợ PDF, Word (.doc/.docx), JPG/PNG · Tối đa 50 MB
                    </Text>

                    <View style={styles.sourceRow}>
                        <Pressable
                            onPress={() => handlePickSource("UPLOAD")}
                            disabled={uploadMutation.isPending}
                            style={styles.sourceBtn}
                        >
                            <Ionicons
                                name="document-outline"
                                size={22}
                                color={colors.primary}
                            />
                            <Text style={styles.sourceText}>Tệp trên máy</Text>
                        </Pressable>

                        <Pressable
                            onPress={() => handlePickSource("CAMERA")}
                            disabled={uploadMutation.isPending}
                            style={styles.sourceBtn}
                        >
                            <Ionicons
                                name="image-outline"
                                size={22}
                                color={colors.success}
                            />
                            <Text style={styles.sourceText}>Ảnh</Text>
                        </Pressable>

                        <Pressable
                            onPress={() => handlePickSource("GOOGLE_DRIVE")}
                            disabled={uploadMutation.isPending}
                            style={styles.sourceBtn}
                        >
                            <Ionicons
                                name="cloud-outline"
                                size={22}
                                color={colors.info}
                            />
                            <Text style={styles.sourceText}>Google Drive</Text>
                        </Pressable>
                    </View>

                    {env.dataMode === "mock" && showSamples && (
                        <View style={styles.sampleBox}>
                            <Text style={styles.sampleHeader}>
                                Chọn file mẫu để test (gồm cả file lỗi):
                            </Text>
                            {sampleFiles.map((sf) => (
                                <Pressable
                                    key={sf.name}
                                    onPress={() => handleUploadSelected(sf)}
                                    style={styles.sampleItem}
                                >
                                    <Text style={styles.sampleName}>
                                        {sf.name}
                                    </Text>
                                    <Text style={styles.subText}>
                                        {(sf.size / (1024 * 1024)).toFixed(1)}{" "}
                                        MB · {sf.source}
                                    </Text>
                                </Pressable>
                            ))}
                        </View>
                    )}

                    {uploadMutation.isPending && (
                        <View style={styles.loadingRow}>
                            <ActivityIndicator size="small" />
                            <Text style={styles.subText}>{uploadStep}</Text>
                        </View>
                    )}

                    {uploadErr && (
                        <Text style={styles.errorText}>{uploadErr}</Text>
                    )}

                    {uploadedFile && (
                        <View style={styles.uploadedBox}>
                            <Text style={styles.uploadedName}>
                                {uploadedFile.original_name}
                            </Text>
                            {uploadedFile.status === "READY" ? (
                                <>
                                    <Text
                                        style={{
                                            color: colors.success,
                                            fontSize: fontSize.xs,
                                        }}
                                    >
                                        Sẵn sàng in · {uploadedFile.page_count}{" "}
                                        trang · Quét: {uploadedFile.scan_status}
                                    </Text>
                                    <View style={{ marginTop: 8 }}>
                                        <AppButton
                                            title="Tiếp tục chọn thông số in"
                                            onPress={() =>
                                                nav.openOptions(uploadedFile)
                                            }
                                        />
                                    </View>
                                </>
                            ) : (
                                <Text style={styles.errorText}>
                                    File bị từ chối ({uploadedFile.reject_reason ?? "Lỗi xử lý"}). Vui lòng chọn file khác.
                                </Text>
                            )}
                        </View>
                    )}
                </View>

                <View style={{ gap: spacing.sm }}>
                    <Text style={styles.sectionTitle}>Lệnh in của tôi</Text>

                    <View style={styles.filterRow}>
                        {FILTER_TABS.map((tab) => {
                            const active = filterStatus === tab.key;
                            return (
                                <Pressable
                                    key={tab.key}
                                    onPress={() => setFilterStatus(tab.key)}
                                    style={[
                                        styles.filterChip,
                                        active && styles.filterChipActive,
                                    ]}
                                >
                                    <Text
                                        style={[
                                            styles.filterText,
                                            active && styles.filterTextActive,
                                        ]}
                                    >
                                        {tab.label}
                                    </Text>
                                </Pressable>
                            );
                        })}
                    </View>

                    {jobsQuery.isPending && <ActivityIndicator />}

                    {jobsQuery.error && (
                        <View style={styles.card}>
                            <Text style={styles.errorText}>
                                {getPrintError(jobsQuery.error)}
                            </Text>
                            <Pressable
                                onPress={() => jobsQuery.refetch()}
                                style={styles.retryBtn}
                            >
                                <Text style={styles.retryText}>Thử lại</Text>
                            </Pressable>
                        </View>
                    )}

                    {!jobsQuery.isPending &&
                        !jobsQuery.error &&
                        (jobsQuery.data?.length ?? 0) === 0 && (
                            <View style={styles.card}>
                                <Text style={styles.subText}>
                                    Chưa có lệnh in nào trong mục này.
                                </Text>
                            </View>
                        )}

                    {jobsQuery.data?.map((job) => (
                        <JobCard
                            key={job.id}
                            job={job}
                            onPress={() => nav.openJobDetail(job)}
                        />
                    ))}
                </View>

                {env.dataMode === "mock" && (
                    <View style={styles.mockTools}>
                        <Text style={styles.subText}>
                            Nút test nhanh (chế độ mock):
                        </Text>
                        <View style={styles.filterRow}>
                            <Pressable
                                onPress={toggleMockIncident}
                                style={styles.mockToggle}
                            >
                                <Text style={styles.mockToggleText}>
                                    Sự cố: {mockIncident ? "BẬT" : "TẮT"}
                                </Text>
                            </Pressable>
                            <Pressable
                                onPress={toggleMockWifi}
                                style={styles.mockToggle}
                            >
                                <Text style={styles.mockToggleText}>
                                    Wi-Fi thư viện: {mockWifi ? "CÓ" : "KHÔNG"}
                                </Text>
                            </Pressable>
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
    body: {
        padding: spacing.md,
        gap: spacing.md,
        paddingBottom: spacing.xl,
    },
    topHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
    },
    title: {
        fontSize: fontSize.title,
        fontWeight: "bold",
        color: colors.primary,
    },
    qrTopBtn: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        backgroundColor: colors.primary,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: radius.md,
    },
    qrTopBtnText: {
        color: colors.surface,
        fontSize: fontSize.xs,
        fontWeight: "600",
    },
    incidentBanner: {
        flexDirection: "row",
        gap: spacing.sm,
        backgroundColor: "#FEF3C7",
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
    },
    quotaCard: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: spacing.md,
    },
    quotaTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
    },
    quotaNum: {
        fontSize: fontSize.lg,
        fontWeight: "700",
        color: colors.accent,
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
    subText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    sourceRow: {
        flexDirection: "row",
        gap: spacing.sm,
        marginTop: 4,
    },
    sourceBtn: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        paddingVertical: 12,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surfaceSecondary,
    },
    sourceText: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.text,
    },
    sampleBox: {
        borderTopWidth: 1,
        borderTopColor: colors.border,
        paddingTop: spacing.sm,
        gap: 6,
    },
    sampleHeader: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.primary,
    },
    sampleItem: {
        padding: spacing.sm,
        borderRadius: radius.sm,
        backgroundColor: colors.surfaceSecondary,
        borderWidth: 1,
        borderColor: colors.border,
    },
    sampleName: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.text,
    },
    loadingRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
    },
    uploadedBox: {
        backgroundColor: colors.surfaceSecondary,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.sm,
        padding: spacing.sm,
        gap: 4,
    },
    uploadedName: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
    },
    filterRow: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: spacing.sm,
    },
    filterChip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: radius.full,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
    },
    filterChipActive: {
        backgroundColor: colors.primary,
        borderColor: colors.primary,
    },
    filterText: {
        fontSize: fontSize.xs,
        color: colors.text,
        fontWeight: "600",
    },
    filterTextActive: {
        color: colors.surface,
    },
    errorText: {
        color: colors.error,
        fontSize: fontSize.xs,
    },
    retryBtn: {
        alignSelf: "flex-start",
        paddingVertical: 4,
    },
    retryText: {
        color: colors.primary,
        fontWeight: "600",
        fontSize: fontSize.sm,
    },
    mockTools: {
        borderTopWidth: 1,
        borderTopColor: colors.border,
        paddingTop: spacing.sm,
        gap: 6,
    },
    mockToggle: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
    },
    mockToggleText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        fontWeight: "600",
    },
});
