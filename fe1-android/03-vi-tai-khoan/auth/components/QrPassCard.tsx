import { useCallback, useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    AppState,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { env } from "../../../src/shared/config/env";
import { useQrTokenMutation } from "../hooks/useAuthQueries";
import { getAuthErrorMessage } from "../services/auth.service";
import { authColors, authFontSize, authRadius, authSpacing } from "../theme";
import type { QrTokenResponse } from "../types/auth";
import QrCodeMatrix from "./QrCodeMatrix";
import StatusBadge from "./StatusBadge";

type Props = {
    accountActive: boolean;
};

const QR_SIZE = 196;

export default function QrPassCard({ accountActive }: Props) {
    const { mutateAsync, isPending } = useQrTokenMutation();
    const [qrData, setQrData] = useState<QrTokenResponse | null>(null);
    const [deadlineMs, setDeadlineMs] = useState<number | null>(null);
    const [secondsLeft, setSecondsLeft] = useState(0);
    const [errorText, setErrorText] = useState<string | null>(null);
    const [expiredNotice, setExpiredNotice] = useState<string | null>(null);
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
        // Xóa mã cũ ngay khi làm mới để không hiển thị mã hết hạn như mã hợp lệ.
        setQrData(null);
        setDeadlineMs(null);
        setSecondsLeft(0);

        try {
            const nextQr = await mutateAsync();
            if (!mountedRef.current) return;

            const expiresAtMs = new Date(nextQr.expires_at).getTime();
            const validTtl = nextQr.ttl_seconds > 0 ? nextQr.ttl_seconds : 30;
            const serverRemaining = Number.isFinite(expiresAtMs)
                ? Math.floor((expiresAtMs - Date.now()) / 1000)
                : NaN;

            // Xử lý nghiêm ngặt hạn dùng từ BE: không bao giờ hiển thị QR đã hết hạn.
            if (Number.isFinite(expiresAtMs) && serverRemaining <= 0) {
                setQrData(null);
                setDeadlineMs(null);
                setSecondsLeft(0);
                setErrorText(
                    "Mã QR nhận từ máy chủ đã hết hạn. Vui lòng thử lại hoặc kiểm tra giờ thiết bị."
                );
                return;
            }

            const effectiveSeconds = Number.isFinite(serverRemaining)
                ? Math.min(serverRemaining, validTtl)
                : validTtl;

            setQrData(nextQr);
            setExpiredNotice(null);
            setDeadlineMs(Date.now() + effectiveSeconds * 1000);
            setSecondsLeft(effectiveSeconds);
        } catch (error) {
            if (!mountedRef.current) return;
            setQrData(null);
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

    // Tự động ẩn mã hết hạn và cấp mã mới (UC-03); dừng nếu đang lỗi để tránh spam request.
    useEffect(() => {
        if (!qrData || !deadlineMs || !accountActive || errorText) {
            return;
        }

        const checkExpiry = () => {
            const remaining = Math.max(
                0,
                Math.ceil((deadlineMs - Date.now()) / 1000)
            );
            setSecondsLeft(remaining);

            if (remaining === 0 && !fetchingRef.current) {
                setExpiredNotice("Mã cũ đã hết hạn — đang cấp mã mới...");
                setQrData(null);
                setDeadlineMs(null);
                void fetchNewQr();
            }
        };

        const intervalId = setInterval(checkExpiry, 1000);
        const subscription = AppState.addEventListener("change", (state) => {
            if (state === "active") {
                checkExpiry();
            }
        });

        return () => {
            clearInterval(intervalId);
            subscription.remove();
        };
    }, [accountActive, deadlineMs, errorText, fetchNewQr, qrData]);

    const isQrValid = Boolean(
        accountActive && qrData && deadlineMs && secondsLeft > 0 && !errorText
    );
    const ttl = qrData?.ttl_seconds ?? 30;
    const progress =
        isQrValid && ttl > 0 ? Math.min(1, Math.max(0, secondsLeft / ttl)) : 0;
    const isLowTime = isQrValid && secondsLeft <= 7;

    function handleSimulateExpired() {
        setExpiredNotice(
            "Mã cũ đã hết hạn / đã sử dụng — không còn hợp lệ, đang cấp mã mới..."
        );
        void fetchNewQr();
    }

    return (
        <View style={styles.card}>
            <View style={styles.header}>
                <View style={styles.titleRow}>
                    <Ionicons
                        name="qr-code-outline"
                        size={20}
                        color={authColors.primary}
                    />
                    <Text style={styles.title}>Mã QR động thay thẻ</Text>
                </View>

                <StatusBadge
                    label={
                        !accountActive
                            ? "Không khả dụng"
                            : errorText
                              ? "Lỗi tải mã"
                              : isQrValid
                                ? `Còn ${secondsLeft}s`
                                : "Hết hạn / làm mới"
                    }
                    tone={
                        !accountActive || errorText
                            ? "error"
                            : isLowTime || !isQrValid
                              ? "warning"
                              : "success"
                    }
                />
            </View>

            <Text style={styles.hint}>
                Đưa mã này trước đầu đọc tại quầy hoặc máy tự phục vụ. Mã chỉ
                dùng một lần và tự động đổi mới khi hết hạn.
            </Text>

            {!accountActive ? (
                <View style={styles.placeholderFrame}>
                    <Ionicons
                        name="lock-closed-outline"
                        size={36}
                        color={authColors.error}
                    />
                    <Text style={styles.errorText}>
                        Tài khoản không ở trạng thái hoạt động nên không thể tạo
                        mã QR.
                    </Text>
                </View>
            ) : errorText ? (
                <View style={styles.placeholderFrame}>
                    <Ionicons
                        name="alert-circle-outline"
                        size={36}
                        color={authColors.error}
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
            ) : !isQrValid ? (
                <View style={styles.placeholderFrame}>
                    <ActivityIndicator
                        size="large"
                        color={authColors.primary}
                    />
                    <Text style={styles.placeholderText}>
                        {expiredNotice ?? "Đang tạo mã QR hợp lệ mới..."}
                    </Text>
                </View>
            ) : (
                <View style={styles.qrArea}>
                    <QrCodeMatrix
                        value={qrData?.qr_payload ?? ""}
                        size={QR_SIZE}
                    />

                    <View style={styles.progressTrack}>
                        <View
                            style={[
                                styles.progressBar,
                                {
                                    width: `${progress * 100}%`,
                                    backgroundColor: isLowTime
                                        ? authColors.gold
                                        : authColors.primary,
                                },
                            ]}
                        />
                    </View>

                    <Text selectable style={styles.payloadText}>
                        {qrData?.qr_payload}
                    </Text>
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
                            color={authColors.surface}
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
                                Mô phỏng mã hết hạn / đã quét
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
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        padding: authSpacing.md,
        gap: authSpacing.sm + 2,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: authSpacing.sm,
        flexWrap: "wrap",
    },
    titleRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.xs,
    },
    title: {
        fontSize: authFontSize.md,
        fontWeight: "700",
        color: authColors.text,
    },
    hint: {
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
        lineHeight: 18,
    },
    qrArea: {
        alignItems: "center",
        gap: authSpacing.sm,
        paddingVertical: authSpacing.xs,
    },
    placeholderFrame: {
        height: QR_SIZE + 44,
        alignItems: "center",
        justifyContent: "center",
        gap: authSpacing.sm,
        backgroundColor: authColors.surfaceMuted,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderStyle: "dashed",
        borderColor: authColors.border,
        paddingHorizontal: authSpacing.lg,
    },
    placeholderText: {
        fontSize: authFontSize.sm,
        color: authColors.textSecondary,
        textAlign: "center",
        lineHeight: 20,
    },
    progressTrack: {
        width: "82%",
        height: 6,
        borderRadius: authRadius.full,
        backgroundColor: authColors.divider,
        overflow: "hidden",
    },
    progressBar: {
        height: "100%",
        borderRadius: authRadius.full,
    },
    payloadText: {
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
        fontVariant: ["tabular-nums"],
    },
    errorText: {
        fontSize: authFontSize.sm,
        color: authColors.error,
        textAlign: "center",
        lineHeight: 20,
    },
    retryButton: {
        paddingVertical: authSpacing.xs + 2,
        paddingHorizontal: authSpacing.md,
        borderRadius: authRadius.full,
        borderWidth: 1,
        borderColor: authColors.error,
        backgroundColor: authColors.surface,
    },
    retryText: {
        color: authColors.error,
        fontSize: authFontSize.xs,
        fontWeight: "700",
    },
    actions: {
        gap: authSpacing.xs + 2,
    },
    primaryAction: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: authSpacing.xs,
        backgroundColor: authColors.primary,
        paddingVertical: authSpacing.sm + 4,
        borderRadius: authRadius.full,
    },
    primaryActionText: {
        color: authColors.surface,
        fontSize: authFontSize.sm,
        fontWeight: "700",
    },
    secondaryAction: {
        alignItems: "center",
        justifyContent: "center",
        paddingVertical: authSpacing.sm + 2,
        borderRadius: authRadius.full,
        borderWidth: 1,
        borderColor: authColors.border,
        backgroundColor: authColors.surfaceMuted,
    },
    secondaryActionText: {
        color: authColors.textSecondary,
        fontSize: authFontSize.xs,
        fontWeight: "600",
    },
    disabled: {
        opacity: 0.6,
    },
});
