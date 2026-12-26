import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { env } from "../../../src/shared/config/env";
import {
    colors,
    fontSize,
    radius,
    spacing,
} from "../../../src/shared/theme";
import { useQrTokenMutation } from "../hooks/useAuthQueries";
import { getAuthErrorMessage } from "../services/auth.service";
import type { QrTokenResponse } from "../types/auth";
import QrCodeMatrix from "./QrCodeMatrix";
import StatusBadge from "./StatusBadge";

type Props = {
    accountActive: boolean;
};

export default function QrPassCard({ accountActive }: Props) {
    const { mutateAsync, isPending } = useQrTokenMutation();
    const [qrData, setQrData] = useState<QrTokenResponse | null>(null);
    const [deadlineMs, setDeadlineMs] = useState<number | null>(null);
    const [secondsLeft, setSecondsLeft] = useState(0);
    const [errorText, setErrorText] = useState<string | null>(null);
    const [usedMessage, setUsedMessage] = useState<string | null>(null);
    const fetchingRef = useRef(false);
    const mountedRef = useRef(true);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const fetchNewQr = useCallback(async () => {
        if (!accountActive || fetchingRef.current) {
            return;
        }

        fetchingRef.current = true;
        setErrorText(null);
        setUsedMessage(null);

        try {
            const nextQr = await mutateAsync();
            if (!mountedRef.current) return;

            setQrData(nextQr);
            const serverRemaining = Math.ceil(
                (new Date(nextQr.expires_at).getTime() - Date.now()) / 1000
            );
            // Tránh vòng lặp refresh liên tục khi đồng hồ thiết bị lệch so với server.
            const validTtl =
                nextQr.ttl_seconds > 0 ? nextQr.ttl_seconds : 30;
            const initialRemaining =
                Number.isFinite(serverRemaining) &&
                serverRemaining > 0 &&
                serverRemaining <= validTtl
                    ? serverRemaining
                    : validTtl;
            setDeadlineMs(Date.now() + initialRemaining * 1000);
            setSecondsLeft(initialRemaining);
        } catch (error) {
            if (!mountedRef.current) return;
            setDeadlineMs(null);
            setSecondsLeft(0);
            setErrorText(getAuthErrorMessage(error));
        } finally {
            fetchingRef.current = false;
        }
    }, [accountActive, mutateAsync]);

    useEffect(() => {
        if (accountActive) {
            void fetchNewQr();
        }
    }, [accountActive, fetchNewQr]);

    // Đếm ngược ttl_seconds và tự cấp mã mới khi hết hạn (UC-03); dừng nếu đang có lỗi.
    useEffect(() => {
        if (!qrData || !deadlineMs || !accountActive || errorText) {
            return;
        }

        const intervalId = setInterval(() => {
            const remaining = Math.max(
                0,
                Math.ceil((deadlineMs - Date.now()) / 1000)
            );
            setSecondsLeft(remaining);

            if (remaining === 0 && !fetchingRef.current) {
                void fetchNewQr();
            }
        }, 1000);

        return () => clearInterval(intervalId);
    }, [accountActive, deadlineMs, errorText, fetchNewQr, qrData]);

    const ttl = qrData?.ttl_seconds ?? 30;
    const progress = ttl > 0 ? Math.min(1, Math.max(0, secondsLeft / ttl)) : 0;
    const isLowTime = secondsLeft > 0 && secondsLeft <= 7;

    function handleSimulateExpired() {
        setDeadlineMs(null);
        setSecondsLeft(0);
        setUsedMessage("Mã cũ đã hết hạn / đã sử dụng — đang cấp mã mới...");
        void fetchNewQr();
    }

    return (
        <View style={styles.card}>
            <View style={styles.header}>
                <View style={styles.titleRow}>
                    <Ionicons
                        name="qr-code-outline"
                        size={20}
                        color={colors.primary}
                    />
                    <Text style={styles.title}>Mã QR động thay thẻ</Text>
                </View>

                <StatusBadge
                    label={
                        !accountActive
                            ? "Không khả dụng"
                            : secondsLeft > 0
                              ? `Còn ${secondsLeft}s`
                              : "Đang làm mới"
                    }
                    tone={
                        !accountActive
                            ? "error"
                            : isLowTime
                              ? "warning"
                              : "success"
                    }
                />
            </View>

            <Text style={styles.hint}>
                Mã do máy chủ cấp, chỉ dùng một lần tại quầy hoặc kiosk tự phục vụ
                và tự động làm mới khi hết hạn.
            </Text>

            {!accountActive ? (
                <View style={styles.noticeBox}>
                    <Ionicons
                        name="lock-closed-outline"
                        size={20}
                        color={colors.error}
                    />
                    <Text style={styles.errorText}>
                        Tài khoản không ở trạng thái hoạt động nên không thể tạo
                        mã QR.
                    </Text>
                </View>
            ) : errorText ? (
                <View style={styles.noticeBox}>
                    <Ionicons
                        name="alert-circle-outline"
                        size={20}
                        color={colors.error}
                    />
                    <Text style={styles.errorText}>{errorText}</Text>
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => void fetchNewQr()}
                        style={styles.retryButton}
                    >
                        <Text style={styles.retryText}>Thử lại</Text>
                    </Pressable>
                </View>
            ) : (
                <View style={styles.qrArea}>
                    {isPending && !qrData ? (
                        <View style={styles.loadingBox}>
                            <ActivityIndicator
                                size="large"
                                color={colors.primary}
                            />
                            <Text style={styles.loadingText}>
                                Đang lấy mã QR từ máy chủ...
                            </Text>
                        </View>
                    ) : (
                        <>
                            <QrCodeMatrix
                                value={qrData?.qr_payload ?? ""}
                                dimmed={isPending || secondsLeft === 0}
                            />

                            <View style={styles.progressTrack}>
                                <View
                                    style={[
                                        styles.progressBar,
                                        {
                                            width: `${progress * 100}%`,
                                            backgroundColor: isLowTime
                                                ? colors.accent
                                                : colors.primary,
                                        },
                                    ]}
                                />
                            </View>

                            {qrData ? (
                                <Text style={styles.payloadText}>
                                    {qrData.qr_payload}
                                </Text>
                            ) : null}

                            {usedMessage ? (
                                <Text style={styles.usedText}>{usedMessage}</Text>
                            ) : null}

                            <Text style={styles.previewNote}>
                                Bản xem trước UI (chưa gắn thư viện QR SVG native).
                            </Text>
                        </>
                    )}
                </View>
            )}

            {accountActive ? (
                <View style={styles.actions}>
                    <Pressable
                        accessibilityRole="button"
                        disabled={isPending}
                        onPress={() => void fetchNewQr()}
                        style={({ pressed }) => [
                            styles.primaryAction,
                            (isPending || pressed) && styles.disabled,
                        ]}
                    >
                        <Ionicons
                            name="refresh-outline"
                            size={16}
                            color={colors.surface}
                        />
                        <Text style={styles.primaryActionText}>
                            {isPending ? "Đang cấp mã..." : "Làm mới mã QR"}
                        </Text>
                    </Pressable>

                    {env.dataMode === "mock" ? (
                        <Pressable
                            accessibilityRole="button"
                            disabled={isPending}
                            onPress={handleSimulateExpired}
                            style={({ pressed }) => [
                                styles.secondaryAction,
                                (isPending || pressed) && styles.disabled,
                            ]}
                        >
                            <Text style={styles.secondaryActionText}>
                                Mô phỏng hết hạn / đã dùng
                            </Text>
                        </Pressable>
                    ) : null}
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.md,
        gap: spacing.sm,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: spacing.sm,
    },
    titleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
    },
    title: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    hint: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        lineHeight: 18,
    },
    qrArea: {
        alignItems: "center",
        gap: spacing.sm,
        paddingVertical: spacing.sm,
    },
    loadingBox: {
        height: 200,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
    },
    loadingText: {
        fontSize: fontSize.sm,
        color: colors.textSecondary,
    },
    progressTrack: {
        width: "80%",
        height: 6,
        borderRadius: radius.full,
        backgroundColor: colors.border,
        overflow: "hidden",
    },
    progressBar: {
        height: "100%",
        borderRadius: radius.full,
    },
    payloadText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        fontVariant: ["tabular-nums"],
    },
    usedText: {
        fontSize: fontSize.xs,
        color: colors.warning,
        fontWeight: "600",
        textAlign: "center",
    },
    previewNote: {
        fontSize: 11,
        color: colors.textSecondary,
        fontStyle: "italic",
        textAlign: "center",
    },
    noticeBox: {
        alignItems: "center",
        gap: spacing.sm,
        padding: spacing.md,
        borderRadius: radius.md,
        backgroundColor: "#FEF2F2",
    },
    errorText: {
        fontSize: fontSize.sm,
        color: colors.error,
        textAlign: "center",
    },
    retryButton: {
        paddingVertical: spacing.xs,
        paddingHorizontal: spacing.md,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: colors.error,
    },
    retryText: {
        color: colors.error,
        fontSize: fontSize.sm,
        fontWeight: "600",
    },
    actions: {
        gap: spacing.xs,
    },
    primaryAction: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.xs,
        backgroundColor: colors.primary,
        paddingVertical: spacing.sm + 2,
        borderRadius: radius.md,
    },
    primaryActionText: {
        color: colors.surface,
        fontSize: fontSize.sm,
        fontWeight: "600",
    },
    secondaryAction: {
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: spacing.sm,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceSecondary,
    },
    secondaryActionText: {
        color: colors.textSecondary,
        fontSize: fontSize.xs,
        fontWeight: "600",
    },
    disabled: {
        opacity: 0.6,
    },
});
