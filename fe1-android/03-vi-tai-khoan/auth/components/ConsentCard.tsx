import { useState } from "react";
import {
    ActivityIndicator,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { env } from "../../../src/shared/config/env";
import { authColors, authFontSize, authRadius, authSpacing } from "../theme";
import StatusBadge from "./StatusBadge";

type Props = {
    consentVersion: string;
    consentRequired: boolean;
    isAccepting: boolean;
    isWithdrawing: boolean;
    errorMessage: string | null;
    onAccept: () => void;
    onWithdraw: () => void;
    onSimulateVersionBump?: () => void;
};

export default function ConsentCard({
    consentVersion,
    consentRequired,
    isAccepting,
    isWithdrawing,
    errorMessage,
    onAccept,
    onWithdraw,
    onSimulateVersionBump,
}: Props) {
    const [confirmWithdraw, setConfirmWithdraw] = useState(false);
    const busy = isAccepting || isWithdrawing;

    function handleConfirmWithdraw() {
        setConfirmWithdraw(false);
        onWithdraw();
    }

    return (
        <View style={styles.card}>
            <View style={styles.header}>
                <View style={styles.titleRow}>
                    <Ionicons
                        name="shield-checkmark-outline"
                        size={20}
                        color={authColors.primary}
                    />
                    <Text style={styles.title}>Đồng ý xử lý dữ liệu</Text>
                </View>

                <StatusBadge
                    label={consentRequired ? "Cần đồng ý" : "Đã đồng ý"}
                    tone={consentRequired ? "warning" : "success"}
                />
            </View>

            <View style={styles.metaRow}>
                <Text style={styles.metaLabel}>Phiên bản điều khoản:</Text>
                <Text style={styles.metaValue}>{consentVersion}</Text>
            </View>

            <Text style={styles.body}>
                Smart-Lib thu thập thông tin tài khoản, lịch sử mượn/trả, hạn
                mức in và nhật ký thông báo để vận hành dịch vụ thư viện và in
                tự phục vụ. Không lưu nội dung file in sau thời hạn xóa tự động.
            </Text>

            {consentRequired ? (
                <View style={styles.warningBox}>
                    <Ionicons
                        name="warning-outline"
                        size={18}
                        color={authColors.warning}
                    />
                    <Text style={styles.warningText}>
                        Bạn chưa đồng ý hoặc điều khoản đã cập nhật phiên bản
                        mới. Quyền mượn sách và in mới đang tạm khóa; bạn vẫn có
                        thể trả sách và thanh toán phạt bình thường.
                    </Text>
                </View>
            ) : (
                <View style={styles.infoBox}>
                    <Ionicons
                        name="information-circle-outline"
                        size={18}
                        color={authColors.primary}
                    />
                    <Text style={styles.infoText}>
                        Sau khi thay đổi trạng thái đồng ý, ứng dụng luôn gọi
                        lại GET /me để lấy quyền mượn sách và in ấn mới nhất từ
                        hệ thống.
                    </Text>
                </View>
            )}

            {errorMessage ? (
                <Text style={styles.errorText}>{errorMessage}</Text>
            ) : null}

            {consentRequired ? (
                <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={onAccept}
                    style={({ pressed }) => [
                        styles.acceptButton,
                        (busy || pressed) && styles.disabled,
                    ]}
                >
                    {isAccepting ? (
                        <ActivityIndicator color={authColors.surface} />
                    ) : (
                        <Text style={styles.acceptButtonText}>
                            Đồng ý phiên bản {consentVersion}
                        </Text>
                    )}
                </Pressable>
            ) : confirmWithdraw ? (
                <View style={styles.confirmBox}>
                    <Text style={styles.confirmTitle}>
                        Xác nhận rút đồng ý dữ liệu?
                    </Text>
                    <Text style={styles.confirmBody}>
                        Bạn sẽ bị chặn mượn sách và tạo lệnh in mới cho tới khi
                        đồng ý lại. Trả sách và thanh toán phạt vẫn hoạt động
                        bình thường.
                    </Text>
                    <View style={styles.confirmActions}>
                        <Pressable
                            accessibilityRole="button"
                            disabled={busy}
                            onPress={() => setConfirmWithdraw(false)}
                            style={styles.cancelButton}
                        >
                            <Text style={styles.cancelButtonText}>Hủy</Text>
                        </Pressable>

                        <Pressable
                            accessibilityRole="button"
                            disabled={busy}
                            onPress={handleConfirmWithdraw}
                            style={({ pressed }) => [
                                styles.dangerButton,
                                (busy || pressed) && styles.disabled,
                            ]}
                        >
                            {isWithdrawing ? (
                                <ActivityIndicator color={authColors.surface} />
                            ) : (
                                <Text style={styles.dangerButtonText}>
                                    Xác nhận rút
                                </Text>
                            )}
                        </Pressable>
                    </View>
                </View>
            ) : (
                <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => setConfirmWithdraw(true)}
                    style={({ pressed }) => [
                        styles.outlineDangerButton,
                        (busy || pressed) && styles.disabled,
                    ]}
                >
                    <Text style={styles.outlineDangerText}>
                        Rút đồng ý xử lý dữ liệu (UC-23)
                    </Text>
                </Pressable>
            )}

            {env.dataMode === "mock" && onSimulateVersionBump ? (
                <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={onSimulateVersionBump}
                    style={({ pressed }) => [
                        styles.mockButton,
                        (busy || pressed) && styles.disabled,
                    ]}
                >
                    <Text style={styles.mockButtonText}>
                        Mô phỏng đổi phiên bản điều khoản (mở lại màn hình đồng ý)
                    </Text>
                </Pressable>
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
    metaRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.xs,
    },
    metaLabel: {
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
    },
    metaValue: {
        fontSize: authFontSize.xs,
        fontWeight: "700",
        color: authColors.primary,
    },
    body: {
        fontSize: authFontSize.sm,
        color: authColors.text,
        lineHeight: 21,
    },
    warningBox: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: authSpacing.xs,
        backgroundColor: authColors.warningBg,
        borderRadius: authRadius.md,
        padding: authSpacing.sm,
    },
    warningText: {
        flex: 1,
        fontSize: authFontSize.xs,
        color: authColors.warning,
        lineHeight: 18,
    },
    infoBox: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: authSpacing.xs,
        backgroundColor: authColors.primaryLight,
        borderRadius: authRadius.md,
        padding: authSpacing.sm,
    },
    infoText: {
        flex: 1,
        fontSize: authFontSize.xs,
        color: authColors.primary,
        lineHeight: 18,
    },
    errorText: {
        fontSize: authFontSize.xs,
        color: authColors.error,
    },
    acceptButton: {
        backgroundColor: authColors.primary,
        paddingVertical: authSpacing.sm + 4,
        borderRadius: authRadius.full,
        alignItems: "center",
    },
    acceptButtonText: {
        color: authColors.surface,
        fontSize: authFontSize.sm,
        fontWeight: "700",
    },
    outlineDangerButton: {
        borderWidth: 1,
        borderColor: authColors.errorBorder,
        backgroundColor: authColors.surface,
        borderRadius: authRadius.full,
        paddingVertical: authSpacing.sm + 4,
        alignItems: "center",
    },
    outlineDangerText: {
        color: authColors.error,
        fontSize: authFontSize.sm,
        fontWeight: "600",
    },
    confirmBox: {
        backgroundColor: authColors.errorBg,
        borderWidth: 1,
        borderColor: authColors.errorBorder,
        borderRadius: authRadius.md,
        padding: authSpacing.sm + 2,
        gap: authSpacing.xs,
    },
    confirmTitle: {
        fontSize: authFontSize.sm,
        fontWeight: "700",
        color: authColors.error,
    },
    confirmBody: {
        fontSize: authFontSize.xs,
        color: authColors.text,
        lineHeight: 18,
    },
    confirmActions: {
        flexDirection: "row",
        gap: authSpacing.sm,
        marginTop: authSpacing.xs,
    },
    cancelButton: {
        flex: 1,
        borderWidth: 1,
        borderColor: authColors.border,
        backgroundColor: authColors.surface,
        borderRadius: authRadius.full,
        paddingVertical: authSpacing.sm,
        alignItems: "center",
    },
    cancelButtonText: {
        color: authColors.text,
        fontSize: authFontSize.sm,
        fontWeight: "600",
    },
    dangerButton: {
        flex: 1,
        backgroundColor: authColors.error,
        borderRadius: authRadius.full,
        paddingVertical: authSpacing.sm,
        alignItems: "center",
    },
    dangerButtonText: {
        color: authColors.surface,
        fontSize: authFontSize.sm,
        fontWeight: "700",
    },
    mockButton: {
        borderWidth: 1,
        borderColor: authColors.border,
        backgroundColor: authColors.surfaceMuted,
        borderRadius: authRadius.full,
        paddingVertical: authSpacing.sm,
        paddingHorizontal: authSpacing.sm,
        alignItems: "center",
    },
    mockButtonText: {
        color: authColors.textSecondary,
        fontSize: 11,
        fontWeight: "600",
        textAlign: "center",
    },
    disabled: {
        opacity: 0.6,
    },
});
