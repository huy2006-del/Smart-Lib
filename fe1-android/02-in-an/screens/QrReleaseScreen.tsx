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
import AppButton from "../../src/shared/components/AppButton";
import { env } from "../../src/shared/config/env";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import {
    useCurrentWifiCampus,
    useMyPrintJobs,
    useReleasePrintJobs,
} from "../hooks/usePrinting";
import { getPrintError, makeIdemKey } from "../services/printing.service";
import type { ReleaseJobsResponse } from "../types/printing";

type Props = {
    preselectedJobId?: string | null;
    onBack: () => void;
};

export default function QrReleaseScreen({ preselectedJobId, onBack }: Props) {
    const wifiQuery = useCurrentWifiCampus();
    const jobsQuery = useMyPrintJobs("HELD");
    const releaseMutation = useReleasePrintJobs();

    const [qrCode, setQrCode] = useState("");
    const [selectedIds, setSelectedIds] = useState<string[]>(
        preselectedJobId ? [preselectedJobId] : []
    );
    const [idemKey, setIdemKey] = useState("");
    const [errorMsg, setErrorMsg] = useState<string | null>(null);
    const [result, setResult] = useState<ReleaseJobsResponse | null>(null);

    const heldJobs = jobsQuery.data ?? [];

    // doi ma QR hoac doi danh sach lenh thi sinh key moi, con retry giu nguyen key cu
    useEffect(() => {
        setIdemKey("");
    }, [qrCode, selectedIds]);

    function toggleJob(id: string) {
        setSelectedIds((prev) =>
            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
        );
    }

    async function handleRelease() {
        if (releaseMutation.isPending) return;
        const trimmed = qrCode.trim();
        if (!trimmed) {
            setErrorMsg("Vui lòng quét hoặc nhập mã QR dán trên máy in");
            return;
        }
        if (!trimmed.startsWith("SLP1.")) {
            setErrorMsg("Mã QR máy in thư viện phải bắt đầu bằng SLP1.");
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
        } catch (err) {
            setErrorMsg(getPrintError(err));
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
                <Text style={styles.title}>Quét QR máy in</Text>
            </View>

            <ScrollView contentContainerStyle={styles.body}>
                <View style={styles.card}>
                    <Text style={styles.sectionTitle}>Kiểm tra Wi-Fi thư viện</Text>
                    {wifiQuery.isPending ? (
                        <ActivityIndicator />
                    ) : wifiQuery.data?.in_library_network ? (
                        <Text style={{ color: colors.success, fontSize: fontSize.xs }}>
                            Đang kết nối Wi-Fi:{" "}
                            {wifiQuery.data.campus?.name ?? "Thư viện"}
                        </Text>
                    ) : (
                        <Text style={{ color: colors.error, fontSize: fontSize.xs }}>
                            Chưa phát hiện Wi-Fi thư viện. Cần kết nối Wi-Fi tại
                            cơ sở để nhả lệnh in.
                        </Text>
                    )}
                </View>

                <View style={styles.card}>
                    <View style={styles.camBox}>
                        <Ionicons
                            name="qr-code-outline"
                            size={44}
                            color={colors.primary}
                        />
                        <Text style={styles.camHint}>
                            Camera quét QR (expo-camera) sẽ bật trên bản dev
                            build Android. Hiện có thể nhập mã QR dán trên máy
                            để test.
                        </Text>
                    </View>

                    <Text style={styles.label}>Mã QR trên máy in</Text>
                    <TextInput
                        value={qrCode}
                        onChangeText={setQrCode}
                        placeholder="Ví dụ: SLP1.CS1-T1-01"
                        autoCapitalize="characters"
                        style={styles.input}
                    />

                    {env.dataMode === "mock" && (
                        <View style={styles.presetWrap}>
                            <Text style={styles.subText}>
                                Chọn nhanh mã máy mẫu (Mock):
                            </Text>
                            <View style={styles.rowWrap}>
                                {[
                                    "SLP1.CS1-T1-01",
                                    "SLP1.CS1-T2-02",
                                    "SLP1.CS1-T3-05",
                                ].map((sample) => (
                                    <Pressable
                                        key={sample}
                                        onPress={() => setQrCode(sample)}
                                        style={styles.presetBtn}
                                    >
                                        <Text style={styles.presetText}>
                                            {sample}
                                        </Text>
                                    </Pressable>
                                ))}
                            </View>
                        </View>
                    )}
                </View>

                <View style={styles.card}>
                    <Text style={styles.sectionTitle}>
                        Lệnh đang chờ nhả ({heldJobs.length})
                    </Text>
                    <Text style={styles.subText}>
                        Không chọn lệnh nào = nhả tất cả lệnh HELD tại cơ sở của
                        máy in.
                    </Text>

                    {jobsQuery.isPending && <ActivityIndicator />}

                    {!jobsQuery.isPending && heldJobs.length === 0 && (
                        <Text style={styles.subText}>
                            Bạn hiện không có lệnh nào ở trạng thái chờ nhả.
                        </Text>
                    )}

                    {heldJobs.map((job) => {
                        const checked = selectedIds.includes(job.id);
                        return (
                            <Pressable
                                key={job.id}
                                onPress={() => toggleJob(job.id)}
                                style={[
                                    styles.jobRow,
                                    checked && styles.jobRowActive,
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
                                    <Text style={styles.jobTitle}>
                                        #{job.code} · {job.original_name}
                                    </Text>
                                    <Text style={styles.subText}>
                                        {job.sheets_planned} tờ · {job.paper_size}{" "}
                                        · {job.color === "COLOR" ? "Màu" : "Đen trắng"}
                                    </Text>
                                </View>
                            </Pressable>
                        );
                    })}
                </View>

                {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}

                <AppButton
                    title="Nhả lệnh tại máy in"
                    onPress={handleRelease}
                    loading={releaseMutation.isPending}
                />

                {result && (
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
                                • Bỏ qua #{item.code}: {item.reason}
                            </Text>
                        ))}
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
    sectionTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    label: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    subText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    camBox: {
        alignItems: "center",
        padding: spacing.md,
        borderRadius: radius.md,
        backgroundColor: colors.primaryLight,
        gap: spacing.sm,
    },
    camHint: {
        fontSize: fontSize.xs,
        color: colors.primary,
        textAlign: "center",
    },
    input: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.sm,
        paddingHorizontal: spacing.sm,
        paddingVertical: 10,
        fontSize: fontSize.sm,
        color: colors.text,
        backgroundColor: colors.surface,
    },
    presetWrap: {
        gap: 6,
    },
    rowWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 6,
    },
    presetBtn: {
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceSecondary,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: radius.sm,
    },
    presetText: {
        fontSize: fontSize.xs,
        color: colors.primary,
        fontWeight: "600",
    },
    jobRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        padding: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.sm,
    },
    jobRowActive: {
        borderColor: colors.primary,
        backgroundColor: "#EEF3F9",
    },
    jobTitle: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.text,
    },
    errorText: {
        color: colors.error,
        fontSize: fontSize.xs,
    },
    resultBox: {
        backgroundColor: "#E7F5EC",
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 4,
    },
    resultTitle: {
        fontWeight: "700",
        color: colors.success,
        fontSize: fontSize.sm,
    },
    resultOk: {
        color: colors.success,
        fontSize: fontSize.xs,
    },
});
