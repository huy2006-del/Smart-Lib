import { useState } from "react";
import {
    ActivityIndicator,
    Pressable,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
    colors,
    fontSize,
    radius,
    spacing,
} from "../../../src/shared/theme";
import StatusBadge from "./StatusBadge";

type Props = {
    consentVersion: string;
    consentRequired: boolean;
    isAccepting: boolean;
    isWithdrawing: boolean;
    errorMessage: string | null;
    onAccept: () => void;
    onWithdraw: () => void;
};

export default function ConsentCard({
    consentVersion,
    consentRequired,
    isAccepting,
    isWithdrawing,
    errorMessage,
    onAccept,
    onWithdraw,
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
                        color={colors.primary}
                    />
                    <Text style={styles.title}>Đồng ý xử lý dữ liệu</Text>
                </View>

                <StatusBadge
                    label={consentRequired ? "Chưa đồng ý" : "Đang hiệu lực"}
                    tone={consentRequired ? "warning" : "success"}
                />
            </View>

            <View style={styles.metaRow}>
                <Text style={styles.metaLabel}>Phiên bản hiện hành:</Text>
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
                        color={colors.warning}
                    />
                    <Text style={styles.warningText}>
                        Bạn chưa đồng ý (hoặc đã rút đồng ý). Quyền mượn sách và
                        tạo lệnh in mới đang tạm khóa; bạn vẫn có thể trả sách và
                        thanh toán phạt bình thường.
                    </Text>
                </View>
            ) : (
                <View style={styles.infoBox}>
                    <Ionicons
                        name="information-circle-outline"
                        size={18}
                        color={colors.info}
                    />
                    <Text style={styles.infoText}>
                        Nếu rút đồng ý, hệ thống sẽ chặn mượn/in mới cho tới khi
                        bạn đồng ý lại phiên bản {consentVersion}.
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
                        <ActivityIndicator color={colors.surface} />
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
                        Bạn sẽ bị chặn mượn sách và tạo lệnh in mới. Trả sách và
                        thanh toán phạt vẫn hoạt động bình thường.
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
                                <ActivityIndicator color={colors.surface} />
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
    metaRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
    },
    metaLabel: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    metaValue: {
        fontSize: fontSize.xs,
        fontWeight: "700",
        color: colors.primary,
    },
    body: {
        fontSize: fontSize.sm,
        color: colors.text,
        lineHeight: 20,
    },
    warningBox: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: spacing.xs,
        backgroundColor: "#FEF3C7",
        borderRadius: radius.md,
        padding: spacing.sm,
    },
    warningText: {
        flex: 1,
        fontSize: fontSize.xs,
        color: colors.warning,
        lineHeight: 18,
    },
    infoBox: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: spacing.xs,
        backgroundColor: colors.primaryLight,
        borderRadius: radius.md,
        padding: spacing.sm,
    },
    infoText: {
        flex: 1,
        fontSize: fontSize.xs,
        color: colors.primary,
        lineHeight: 18,
    },
    errorText: {
        fontSize: fontSize.xs,
        color: colors.error,
    },
    acceptButton: {
        backgroundColor: colors.primary,
        paddingVertical: spacing.sm + 2,
        borderRadius: radius.md,
        alignItems: "center",
    },
    acceptButtonText: {
        color: colors.surface,
        fontSize: fontSize.sm,
        fontWeight: "700",
    },
    outlineDangerButton: {
        borderWidth: 1,
        borderColor: colors.error,
        borderRadius: radius.md,
        paddingVertical: spacing.sm + 2,
        alignItems: "center",
    },
    outlineDangerText: {
        color: colors.error,
        fontSize: fontSize.sm,
        fontWeight: "600",
    },
    confirmBox: {
        backgroundColor: "#FEF2F2",
        borderWidth: 1,
        borderColor: "#FECACA",
        borderRadius: radius.md,
        padding: spacing.sm,
        gap: spacing.xs,
    },
    confirmTitle: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.error,
    },
    confirmBody: {
        fontSize: fontSize.xs,
        color: colors.text,
        lineHeight: 18,
    },
    confirmActions: {
        flexDirection: "row",
        gap: spacing.sm,
        marginTop: spacing.xs,
    },
    cancelButton: {
        flex: 1,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        borderRadius: radius.md,
        paddingVertical: spacing.sm,
        alignItems: "center",
    },
    cancelButtonText: {
        color: colors.text,
        fontSize: fontSize.sm,
        fontWeight: "600",
    },
    dangerButton: {
        flex: 1,
        backgroundColor: colors.error,
        borderRadius: radius.md,
        paddingVertical: spacing.sm,
        alignItems: "center",
    },
    dangerButtonText: {
        color: colors.surface,
        fontSize: fontSize.sm,
        fontWeight: "700",
    },
    disabled: {
        opacity: 0.6,
    },
});
