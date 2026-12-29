import { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Linking,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";
import {
    CameraView,
    useCameraPermissions,
    type BarcodeScanningResult,
} from "expo-camera";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import {
    useCurrentWifiCampus,
    useMyPrintJobs,
    useReleasePrintJobs,
} from "../hooks/usePrinting";
import {
    getPrintError,
    getSkipReasonText,
    makeIdemKey,
} from "../services/printing.service";
import type { ReleaseJobsResponse } from "../types/printing";

type Props = {
    preselectedJobId?: string | null;
    onBack: () => void;
};

export default function QrReleaseScreen({ preselectedJobId, onBack }: Props) {
    const wifiQuery = useCurrentWifiCampus();
    const jobsQuery = useMyPrintJobs("HELD");
    const releaseMutation = useReleasePrintJobs();
    const [permission, requestPermission] = useCameraPermissions();

    const [qrCode, setQrCode] = useState("");
    const [showManualInput, setShowManualInput] = useState(false);
    const [selectedIds, setSelectedIds] = useState<string[]>(
        preselectedJobId ? [preselectedJobId] : []
    );
    const [showJobList, setShowJobList] = useState(false);
    const [idemKey, setIdemKey] = useState("");
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [result, setResult] = useState<ReleaseJobsResponse | null>(null);
    const [scannerPaused, setScannerPaused] = useState(false);
    const [cameraMountError, setCameraMountError] = useState(false);

    // chan quet trung ma va gui trung lenh khi camera doc lien tuc
    const scanLockRef = useRef(false);
    const lastScanRef = useRef<{ code: string; at: number } | null>(null);

    const heldJobs = jobsQuery.data ?? [];

    useEffect(() => {
        setIdemKey("");
    }, [qrCode, selectedIds]);

    function toggleJob(id: string) {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
    }

    const activeJobs =
        selectedIds.length > 0
            ? heldJobs.filter((j) => selectedIds.includes(j.id))
            : heldJobs;
    const primaryJob = activeJobs[0];
    const totalSheets = activeJobs.reduce(
        (sum, j) => sum + j.sheets_planned,
        0
    );

    const wifiConnected = Boolean(wifiQuery.data?.in_library_network);
    const wifiCampusId = wifiQuery.data?.campus?.id ?? null;
    const rawCampus = wifiQuery.data?.campus?.name ?? "Chưa xác định";
    const campusLabel = wifiConnected ? rawCampus.split(" - ")[0] : "Ngoài mạng";

    const hasCampusMismatch =
        wifiConnected &&
        Boolean(wifiCampusId) &&
        activeJobs.length > 0 &&
        activeJobs.every((j) => j.campus_id !== wifiCampusId);

    async function submitReleaseCode(rawCode: string, fromScanner: boolean) {
        if (releaseMutation.isPending) return;
        const trimmed = rawCode.trim();

        if (!trimmed) {
            setShowManualInput(true);
            setErrorMsg("Vui lòng nhập hoặc quét mã QR dán trên máy in.");
            return;
        }
        if (!trimmed.startsWith("SLP1.")) {
            setErrorMsg(
                "Mã QR không đúng định dạng máy in thư viện (phải bắt đầu bằng SLP1.)."
            );
            if (fromScanner) setScannerPaused(true);
            return;
        }
        if (!wifiQuery.isPending && !wifiConnected) {
            setErrorMsg(
                "Bạn chưa kết nối Wi-Fi thư viện. Hãy kết nối Wi-Fi cơ sở đang đứng rồi thử lại."
            );
            if (fromScanner) setScannerPaused(true);
            return;
        }
        if (!jobsQuery.isPending && activeJobs.length === 0) {
            setErrorMsg(
                "Bạn chưa có lệnh in nào sẵn sàng in (đã thanh toán hoặc miễn phí)."
            );
            if (fromScanner) setScannerPaused(true);
            return;
        }
        if (hasCampusMismatch) {
            setErrorMsg(
                "Lệnh in đang chọn thuộc cơ sở khác với Wi-Fi thư viện hiện tại."
            );
            if (fromScanner) setScannerPaused(true);
            return;
        }

        setErrorMsg(null);
        setResult(null);

        const keyToSend = idemKey || makeIdemKey();
        if (!idemKey) setIdemKey(keyToSend);

        try {
            const res = await releaseMutation.mutateAsync({
                payload: {
                    printer_qr: trimmed,
                    job_ids: selectedIds.length > 0 ? selectedIds : undefined,
                },
                idemKey: keyToSend,
            });
            setResult(res);
            setSelectedIds([]);
            setIdemKey("");
            setScannerPaused(true);
        } catch (err) {
            setErrorMsg(getPrintError(err));
            if (fromScanner) setScannerPaused(true);
        }
    }

    function handleBarcodeScanned(scan: BarcodeScanningResult) {
        if (scanLockRef.current || scannerPaused || releaseMutation.isPending) {
            return;
        }
        const scannedCode = (scan.data ?? "").trim();
        if (!scannedCode) return;

        const now = Date.now();
        if (
            lastScanRef.current &&
            lastScanRef.current.code === scannedCode &&
            now - lastScanRef.current.at < 3500
        ) {
            return;
        }

        scanLockRef.current = true;
        lastScanRef.current = { code: scannedCode, at: now };
        setQrCode(scannedCode);
        setScannerPaused(true);

        submitReleaseCode(scannedCode, true).finally(() => {
            scanLockRef.current = false;
        });
    }

    function handleResetScanner() {
        scanLockRef.current = false;
        setScannerPaused(false);
        setErrorMsg(null);
        setResult(null);
    }

    const canUseLiveCamera =
        Platform.OS !== "web" &&
        Boolean(permission?.granted) &&
        !cameraMountError;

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
                        <Text style={styles.title}>Quét QR máy in</Text>
                    </View>

                    <View style={styles.scannerCard}>
                        {canUseLiveCamera ? (
                            <CameraView
                                style={styles.liveCamera}
                                facing="back"
                                barcodeScannerSettings={{
                                    barcodeTypes: ["qr"],
                                }}
                                onBarcodeScanned={
                                    scannerPaused
                                        ? undefined
                                        : handleBarcodeScanned
                                }
                                onMountError={() => setCameraMountError(true)}
                            />
                        ) : (
                            <View style={styles.printerPanelBg}>
                                <View style={styles.printerPanelTop} />
                                <View style={styles.printerPanelFront} />
                            </View>
                        )}

                        <View
                            style={styles.finderOverlay}
                            pointerEvents="box-none"
                        >
                            <View style={styles.finderFrame}>
                                <View style={[styles.corner, styles.cornerTL]} />
                                <View style={[styles.corner, styles.cornerTR]} />
                                <View style={[styles.corner, styles.cornerBL]} />
                                <View style={[styles.corner, styles.cornerBR]} />

                                {!canUseLiveCamera && Platform.OS === "web" && (
                                    <Pressable
                                        onPress={() =>
                                            setShowManualInput(true)
                                        }
                                        style={styles.qrSticker}
                                    >
                                        <View style={styles.stickerTopRow}>
                                            <Ionicons
                                                name="paper-plane"
                                                size={12}
                                                color={colors.primary}
                                            />
                                            <Text style={styles.stickerBrand}>
                                                Smart-Lib UTH
                                            </Text>
                                        </View>
                                        <Ionicons
                                            name="qr-code"
                                            size={84}
                                            color={colors.text}
                                        />
                                        <View style={styles.stickerBottomBand}>
                                            <Text style={styles.stickerHint}>
                                                Quét để in
                                            </Text>
                                        </View>
                                    </Pressable>
                                )}

                                {!canUseLiveCamera && Platform.OS !== "web" && (
                                    <View style={styles.permissionOverlay}>
                                        <Ionicons
                                            name="camera-outline"
                                            size={30}
                                            color={colors.surface}
                                        />
                                        <Text style={styles.permText}>
                                            {cameraMountError
                                                ? "Không mở được camera"
                                                : permission?.canAskAgain ===
                                                  false
                                                ? "Quyền camera đang tắt"
                                                : "Cần quyền camera để quét QR"}
                                        </Text>
                                        {permission?.canAskAgain === false ? (
                                            <Pressable
                                                onPress={() =>
                                                    Linking.openSettings()
                                                }
                                                style={styles.permBtn}
                                            >
                                                <Text style={styles.permBtnText}>
                                                    Mở cài đặt
                                                </Text>
                                            </Pressable>
                                        ) : (
                                            <Pressable
                                                onPress={() =>
                                                    requestPermission()
                                                }
                                                style={styles.permBtn}
                                            >
                                                <Text style={styles.permBtnText}>
                                                    Cho phép camera
                                                </Text>
                                            </Pressable>
                                        )}
                                    </View>
                                )}
                            </View>

                            {canUseLiveCamera && scannerPaused && (
                                <Pressable
                                    onPress={handleResetScanner}
                                    style={styles.rescanPill}
                                >
                                    <Ionicons
                                        name="refresh"
                                        size={14}
                                        color={colors.primary}
                                    />
                                    <Text style={styles.rescanText}>
                                        Quét mã khác
                                    </Text>
                                </Pressable>
                            )}
                        </View>
                    </View>

                    <Text style={styles.promptTitle}>
                        Đưa mã QR trên máy in vào khung
                    </Text>

                    <Pressable
                        onPress={() => wifiQuery.refetch()}
                        style={styles.wifiPill}
                    >
                        {wifiQuery.isPending ? (
                            <ActivityIndicator
                                size="small"
                                color={colors.primary}
                            />
                        ) : (
                            <>
                                <View style={styles.wifiLeft}>
                                    <View
                                        style={[
                                            styles.statusDot,
                                            {
                                                backgroundColor: wifiConnected
                                                    ? colors.success
                                                    : colors.error,
                                            },
                                        ]}
                                    />
                                    <Text style={styles.wifiText}>
                                        {wifiConnected
                                            ? "Đã kết nối Wi-Fi thư viện"
                                            : "Chưa kết nối Wi-Fi thư viện"}
                                    </Text>
                                </View>
                                <View style={styles.wifiDivider} />
                                <View style={styles.wifiRight}>
                                    <Ionicons
                                        name="location-outline"
                                        size={15}
                                        color={colors.primary}
                                    />
                                    <Text
                                        style={styles.wifiCampus}
                                        numberOfLines={1}
                                    >
                                        {campusLabel}
                                    </Text>
                                </View>
                            </>
                        )}
                    </Pressable>

                    {hasCampusMismatch && (
                        <Text style={styles.warnText}>
                            Lưu ý: Lệnh đang chọn thuộc cơ sở khác với Wi-Fi thư
                            viện hiện tại.
                        </Text>
                    )}

                    <View style={styles.jobSelectCard}>
                        <Pressable
                            onPress={() => setShowJobList((v) => !v)}
                            style={styles.jobSelectHeader}
                        >
                            <View style={styles.jobIconBox}>
                                <Ionicons
                                    name="document-text-outline"
                                    size={20}
                                    color={colors.text}
                                />
                            </View>
                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={styles.jobSelectTitle}>
                                    Lệnh sẽ in
                                </Text>
                                <Text style={styles.jobSelectSub}>
                                    {jobsQuery.isPending
                                        ? "Đang tải danh sách lệnh..."
                                        : activeJobs.length === 0
                                        ? "Không có lệnh nào sẵn sàng in"
                                        : activeJobs.length === 1 && primaryJob
                                        ? `#${primaryJob.code} · ${primaryJob.sheets_planned} tờ`
                                        : `${activeJobs.length} lệnh · ${totalSheets} tờ`}
                                </Text>
                            </View>
                            <Ionicons
                                name={
                                    showJobList
                                        ? "chevron-down"
                                        : "chevron-forward"
                                }
                                size={18}
                                color={colors.textSecondary}
                            />
                        </Pressable>

                        {showJobList && heldJobs.length > 0 && (
                            <View style={styles.jobListWrap}>
                                {heldJobs.map((job) => {
                                    const checked = selectedIds.includes(
                                        job.id
                                    );
                                    return (
                                        <Pressable
                                            key={job.id}
                                            onPress={() => toggleJob(job.id)}
                                            style={[
                                                styles.jobOptionRow,
                                                checked &&
                                                    styles.jobOptionRowActive,
                                            ]}
                                        >
                                            <Ionicons
                                                name={
                                                    checked
                                                        ? "checkbox"
                                                        : "square-outline"
                                                }
                                                size={20}
                                                color={colors.primary}
                                            />
                                            <View style={{ flex: 1 }}>
                                                <Text
                                                    style={styles.jobOptionName}
                                                    numberOfLines={1}
                                                >
                                                    #{job.code} ·{" "}
                                                    {job.original_name}
                                                </Text>
                                                <Text
                                                    style={styles.jobSelectSub}
                                                >
                                                    {job.sheets_planned} tờ ·{" "}
                                                    {job.paper_size} ·{" "}
                                                    {job.color === "COLOR"
                                                        ? "In màu"
                                                        : "Đen trắng"}
                                                </Text>
                                            </View>
                                        </Pressable>
                                    );
                                })}
                            </View>
                        )}
                    </View>

                    {showManualInput && (
                        <View style={styles.manualCard}>
                            <TextInput
                                value={qrCode}
                                onChangeText={setQrCode}
                                placeholder="Nhập mã QR dán trên máy (vd: SLP1.CS1-T1-01)"
                                placeholderTextColor={colors.textSecondary}
                                autoCapitalize="characters"
                                style={styles.manualInput}
                            />
                            <Pressable
                                onPress={() =>
                                    submitReleaseCode(qrCode, false)
                                }
                                disabled={releaseMutation.isPending}
                                style={({ pressed }) => [
                                    styles.manualSubmitBtn,
                                    (releaseMutation.isPending || pressed) && {
                                        opacity: 0.8,
                                    },
                                ]}
                            >
                                {releaseMutation.isPending ? (
                                    <ActivityIndicator
                                        size="small"
                                        color={colors.surface}
                                    />
                                ) : (
                                    <Text style={styles.manualSubmitText}>
                                        Bắt đầu in
                                    </Text>
                                )}
                            </Pressable>
                        </View>
                    )}

                    {errorMsg ? (
                        <View style={styles.errorWrap}>
                            <Text style={styles.errorText}>{errorMsg}</Text>
                        </View>
                    ) : result ? (
                        <View style={styles.resultBox}>
                            <Text style={styles.resultTitle}>
                                Đã gửi lệnh tới {result.printer.name}
                            </Text>
                            {result.released.map((item) => (
                                <Text key={item.id} style={styles.resultOk}>
                                    • Đã nhả #{item.code} ({item.sheets} tờ)
                                </Text>
                            ))}
                            {result.skipped.map((item) => (
                                <Text key={item.id} style={styles.errorText}>
                                    • Bỏ qua #{item.code}:{" "}
                                    {getSkipReasonText(item.reason)}
                                </Text>
                            ))}
                        </View>
                    ) : null}

                    <Pressable onPress={() => setShowManualInput((v) => !v)}>
                        <Text style={styles.footerHint}>
                            {showManualInput
                                ? "Ẩn nhập mã QR thủ công"
                                : "Quét mã để bắt đầu in · Hoặc nhập mã thủ công"}
                        </Text>
                    </Pressable>

                    <Pressable
                        onPress={onBack}
                        style={({ pressed }) => [
                            styles.cancelScanBtn,
                            pressed && { opacity: 0.75 },
                        ]}
                    >
                        <Text style={styles.cancelScanText}>Hủy quét</Text>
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
        gap: 16,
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
    scannerCard: {
        height: 310,
        backgroundColor: colors.primaryDark,
        borderRadius: radius.xl,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        position: "relative",
    },
    liveCamera: {
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
    },
    printerPanelBg: {
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        justifyContent: "flex-end",
        alignItems: "center",
    },
    printerPanelTop: {
        width: "82%",
        height: 46,
        backgroundColor: `${colors.surface}14`,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
    },
    printerPanelFront: {
        width: "88%",
        height: 220,
        backgroundColor: `${colors.surface}22`,
        borderTopLeftRadius: 14,
        borderTopRightRadius: 14,
    },
    finderOverlay: {
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
    },
    finderFrame: {
        width: 210,
        height: 210,
        alignItems: "center",
        justifyContent: "center",
        position: "relative",
    },
    corner: {
        position: "absolute",
        width: 34,
        height: 34,
        borderColor: colors.primaryLight,
    },
    cornerTL: {
        top: 0,
        left: 0,
        borderTopWidth: 4,
        borderLeftWidth: 4,
        borderTopLeftRadius: 14,
    },
    cornerTR: {
        top: 0,
        right: 0,
        borderTopWidth: 4,
        borderRightWidth: 4,
        borderTopRightRadius: 14,
    },
    cornerBL: {
        bottom: 0,
        left: 0,
        borderBottomWidth: 4,
        borderLeftWidth: 4,
        borderBottomLeftRadius: 14,
    },
    cornerBR: {
        bottom: 0,
        right: 0,
        borderBottomWidth: 4,
        borderRightWidth: 4,
        borderBottomRightRadius: 14,
    },
    qrSticker: {
        width: 146,
        height: 158,
        borderRadius: radius.md,
        backgroundColor: colors.surface,
        alignItems: "center",
        justifyContent: "space-between",
        paddingTop: 10,
        overflow: "hidden",
    },
    stickerTopRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
    },
    stickerBrand: {
        fontSize: 11,
        fontWeight: "700",
        color: colors.primary,
    },
    stickerBottomBand: {
        width: "100%",
        backgroundColor: colors.primaryLight,
        paddingVertical: 5,
        alignItems: "center",
    },
    stickerHint: {
        fontSize: 11,
        fontWeight: "700",
        color: colors.primary,
    },
    permissionOverlay: {
        alignItems: "center",
        justifyContent: "center",
        paddingHorizontal: 14,
        gap: 8,
    },
    permText: {
        fontSize: fontSize.xs,
        color: colors.surface,
        textAlign: "center",
        fontWeight: "600",
    },
    permBtn: {
        backgroundColor: colors.surface,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: radius.full,
    },
    permBtnText: {
        fontSize: fontSize.xs,
        fontWeight: "700",
        color: colors.primary,
    },
    rescanPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        backgroundColor: colors.surface,
        paddingHorizontal: 14,
        paddingVertical: 7,
        borderRadius: radius.full,
    },
    rescanText: {
        fontSize: fontSize.xs,
        fontWeight: "700",
        color: colors.primary,
    },
    promptTitle: {
        fontSize: fontSize.lg,
        fontWeight: "700",
        color: colors.text,
        textAlign: "center",
        marginTop: 2,
    },
    wifiPill: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: `${colors.primary}14`,
        borderRadius: radius.full,
        paddingHorizontal: 14,
        paddingVertical: 10,
        gap: 10,
    },
    wifiLeft: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
    statusDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
    },
    wifiText: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.text,
    },
    wifiDivider: {
        width: 1,
        height: 16,
        backgroundColor: colors.border,
    },
    wifiRight: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        flexShrink: 1,
    },
    wifiCampus: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.primary,
    },
    warnText: {
        fontSize: fontSize.xs,
        color: colors.warning,
        textAlign: "center",
    },
    jobSelectCard: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.lg,
        overflow: "hidden",
    },
    jobSelectHeader: {
        flexDirection: "row",
        alignItems: "center",
        padding: 14,
        gap: 12,
    },
    jobIconBox: {
        width: 42,
        height: 42,
        borderRadius: radius.md,
        backgroundColor: colors.surfaceSecondary,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: "center",
        justifyContent: "center",
    },
    jobSelectTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
    },
    jobSelectSub: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    jobListWrap: {
        borderTopWidth: 1,
        borderTopColor: colors.border,
        padding: spacing.sm,
        gap: 6,
    },
    jobOptionRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        padding: 10,
        borderRadius: radius.sm,
        backgroundColor: colors.surfaceSecondary,
    },
    jobOptionRowActive: {
        backgroundColor: colors.primaryLight,
    },
    jobOptionName: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    manualCard: {
        flexDirection: "row",
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: 5,
        gap: 6,
        alignItems: "center",
    },
    manualInput: {
        flex: 1,
        paddingHorizontal: 10,
        paddingVertical: 8,
        fontSize: fontSize.xs,
        color: colors.text,
    },
    manualSubmitBtn: {
        backgroundColor: colors.primary,
        paddingHorizontal: 14,
        paddingVertical: 9,
        borderRadius: radius.sm,
    },
    manualSubmitText: {
        fontSize: fontSize.xs,
        fontWeight: "700",
        color: colors.surface,
    },
    footerHint: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        textAlign: "center",
        paddingVertical: 4,
    },
    resultBox: {
        backgroundColor: `${colors.success}1A`,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 4,
    },
    resultTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.success,
    },
    resultOk: {
        fontSize: fontSize.xs,
        color: colors.success,
    },
    errorWrap: {
        backgroundColor: `${colors.error}12`,
        borderRadius: radius.sm,
        padding: spacing.sm,
    },
    errorText: {
        fontSize: fontSize.xs,
        color: colors.error,
        textAlign: "center",
    },
    cancelScanBtn: {
        borderWidth: 1,
        borderColor: colors.error,
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        paddingVertical: 15,
        alignItems: "center",
    },
    cancelScanText: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.error,
    },
});
