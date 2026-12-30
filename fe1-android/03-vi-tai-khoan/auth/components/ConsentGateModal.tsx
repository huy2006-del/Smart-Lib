import { useState } from "react";
import {
    ActivityIndicator,
    Modal,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../../src/feature/auth/AuthContext";
import { useAcceptConsent } from "../hooks/useAuthQueries";
import { getAuthErrorMessage } from "../services/auth.service";
import { authColors, authFontSize, authRadius, authSpacing } from "../theme";
import StatusBadge from "./StatusBadge";

/**
 * Tự động hiển thị khi người dùng chưa đồng ý xử lý dữ liệu
 * hoặc khi BE cập nhật phiên bản điều khoản mới.
 */
export default function ConsentGateModal() {
    const {
        user,
        shouldShowConsentGate,
        applyProfileFromServer,
        dismissConsentGateForCurrentVersion,
        signOut,
    } = useAuth();

    const acceptMutation = useAcceptConsent(user?.id, user?.role);
    const [errorText, setErrorText] = useState<string | null>(null);

    if (!user || !shouldShowConsentGate) {
        return null;
    }

    async function handleAccept() {
        if (!user || acceptMutation.isPending) return;
        setErrorText(null);

        try {
            // useAcceptConsent đã gọi POST /me/consents rồi gọi lại GET /me để lấy quyền thật từ BE.
            const updatedProfile = await acceptMutation.mutateAsync(
                user.consentVersion
            );
            applyProfileFromServer(updatedProfile);
        } catch (error) {
            setErrorText(getAuthErrorMessage(error));
        }
    }

    return (
        <Modal
            visible={shouldShowConsentGate}
            animationType="slide"
            presentationStyle="fullScreen"
            onRequestClose={dismissConsentGateForCurrentVersion}
        >
            <SafeAreaView style={styles.container}>
                <ScrollView contentContainerStyle={styles.content}>
                    <View style={styles.iconCircle}>
                        <Ionicons
                            name="shield-checkmark-outline"
                            size={34}
                            color={authColors.primary}
                        />
                    </View>

                    <StatusBadge
                        label={`Điều khoản phiên bản ${user.consentVersion}`}
                        tone="warning"
                    />

                    <Text style={styles.title}>
                        Đồng ý xử lý dữ liệu cá nhân
                    </Text>

                    <Text style={styles.subtitle}>
                        Để mượn sách và sử dụng dịch vụ in tự phục vụ tại thư
                        viện UTH, vui lòng xác nhận đồng ý điều khoản phiên bản{" "}
                        <Text style={styles.bold}>{user.consentVersion}</Text>.
                    </Text>

                    <View style={styles.card}>
                        <View style={styles.pointRow}>
                            <Ionicons
                                name="checkmark-circle-outline"
                                size={18}
                                color={authColors.primary}
                            />
                            <Text style={styles.pointText}>
                                Lưu thông tin định danh (tên, email trường, mã
                                số, thẻ thư viện) để xác thực bạn đọc.
                            </Text>
                        </View>

                        <View style={styles.pointRow}>
                            <Ionicons
                                name="checkmark-circle-outline"
                                size={18}
                                color={authColors.primary}
                            />
                            <Text style={styles.pointText}>
                                Lưu lịch sử mượn/trả, hạn mức in và nhật ký
                                thông báo theo thời hạn quy định.
                            </Text>
                        </View>

                        <View style={styles.pointRow}>
                            <Ionicons
                                name="lock-closed-outline"
                                size={18}
                                color={authColors.primary}
                            />
                            <Text style={styles.pointText}>
                                Không lưu giữ nội dung tài liệu in sau thời hạn
                                xóa tự động; bạn có thể rút đồng ý, xuất JSON
                                hoặc gửi yêu cầu xóa bất kỳ lúc nào.
                            </Text>
                        </View>
                    </View>

                    {errorText ? (
                        <View style={styles.errorBox}>
                            <Ionicons
                                name="alert-circle-outline"
                                size={18}
                                color={authColors.error}
                            />
                            <Text style={styles.errorText}>{errorText}</Text>
                        </View>
                    ) : null}

                    <Pressable
                        accessibilityRole="button"
                        disabled={acceptMutation.isPending}
                        onPress={() => void handleAccept()}
                        style={({ pressed }) => [
                            styles.primaryButton,
                            (acceptMutation.isPending || pressed) &&
                                styles.dimmed,
                        ]}
                    >
                        {acceptMutation.isPending ? (
                            <ActivityIndicator color={authColors.surface} />
                        ) : (
                            <Text style={styles.primaryButtonText}>
                                Tôi đồng ý (phiên bản {user.consentVersion})
                            </Text>
                        )}
                    </Pressable>

                    <Pressable
                        accessibilityRole="button"
                        disabled={acceptMutation.isPending}
                        onPress={dismissConsentGateForCurrentVersion}
                        style={({ pressed }) => [
                            styles.secondaryButton,
                            pressed && styles.dimmed,
                        ]}
                    >
                        <Text style={styles.secondaryButtonText}>
                            Để sau (chỉ xem, trả sách / nộp phạt)
                        </Text>
                    </Pressable>

                    <Pressable
                        accessibilityRole="button"
                        disabled={acceptMutation.isPending}
                        onPress={() => void signOut()}
                        style={styles.logoutLink}
                    >
                        <Text style={styles.logoutLinkText}>Đăng xuất</Text>
                    </Pressable>
                </ScrollView>
            </SafeAreaView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: authColors.background,
    },
    content: {
        flexGrow: 1,
        justifyContent: "center",
        padding: authSpacing.lg,
        gap: authSpacing.md,
    },
    iconCircle: {
        width: 68,
        height: 68,
        borderRadius: authRadius.full,
        backgroundColor: authColors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    title: {
        fontSize: authFontSize.title,
        fontWeight: "800",
        color: authColors.text,
    },
    subtitle: {
        fontSize: authFontSize.sm,
        color: authColors.textSecondary,
        lineHeight: 22,
    },
    bold: {
        fontWeight: "700",
        color: authColors.text,
    },
    card: {
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        padding: authSpacing.md,
        gap: authSpacing.sm + 4,
    },
    pointRow: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: authSpacing.sm,
    },
    pointText: {
        flex: 1,
        fontSize: authFontSize.sm,
        color: authColors.text,
        lineHeight: 20,
    },
    errorBox: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: authSpacing.xs,
        backgroundColor: authColors.errorBg,
        borderWidth: 1,
        borderColor: authColors.errorBorder,
        borderRadius: authRadius.md,
        padding: authSpacing.sm,
    },
    errorText: {
        flex: 1,
        color: authColors.error,
        fontSize: authFontSize.xs,
        lineHeight: 18,
    },
    primaryButton: {
        backgroundColor: authColors.primary,
        borderRadius: authRadius.full,
        paddingVertical: authSpacing.md,
        alignItems: "center",
    },
    primaryButtonText: {
        color: authColors.surface,
        fontSize: authFontSize.md,
        fontWeight: "700",
    },
    secondaryButton: {
        backgroundColor: authColors.surface,
        borderRadius: authRadius.full,
        borderWidth: 1,
        borderColor: authColors.border,
        paddingVertical: authSpacing.sm + 4,
        alignItems: "center",
    },
    secondaryButtonText: {
        color: authColors.textSecondary,
        fontSize: authFontSize.sm,
        fontWeight: "600",
    },
    logoutLink: {
        alignItems: "center",
        paddingVertical: authSpacing.xs,
    },
    logoutLinkText: {
        color: authColors.error,
        fontSize: authFontSize.sm,
        fontWeight: "600",
    },
    dimmed: {
        opacity: 0.6,
    },
});
