import { useState } from "react";
import {
    ActivityIndicator,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../../src/feature/auth/AuthContext";
import AppButton from "../../../src/shared/components/AppButton";
import { env } from "../../../src/shared/config/env";
import {
    colors,
    fontSize,
    radius,
    spacing,
} from "../../../src/shared/theme";
import StatusBadge from "../components/StatusBadge";
import { getMockScenarioError } from "../mocks/auth.mock";
import type { AuthRole, MockLoginScenario } from "../types/auth";

const ERROR_SCENARIOS: { id: MockLoginScenario; label: string }[] = [
    { id: "CANCELLED", label: "Hủy Google" },
    { id: "DOMAIN_NOT_ALLOWED", label: "Sai domain" },
    { id: "ACCOUNT_LOCKED", label: "Tài khoản khóa" },
    { id: "SESSION_EXPIRED", label: "Phiên hết hạn" },
];

export default function LoginScreen() {
    const { sessionStatus, authNotice, clearAuthNotice, signInMock } = useAuth();
    const [loadingRole, setLoadingRole] = useState<AuthRole | null>(null);
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [apiNotice, setApiNotice] = useState<string | null>(null);

    if (sessionStatus === "loading") {
        return (
            <SafeAreaView style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={colors.surface} />
                <Text style={styles.loadingText}>
                    Đang kiểm tra phiên đăng nhập...
                </Text>
            </SafeAreaView>
        );
    }

    function handleMockLogin(role: AuthRole) {
        if (loadingRole) return;
        setErrorMessage(null);
        clearAuthNotice();
        setLoadingRole(role);

        try {
            signInMock(role);
        } catch (error) {
            setErrorMessage(
                error instanceof Error
                    ? error.message
                    : "Không thể đăng nhập thử nghiệm."
            );
        } finally {
            setLoadingRole(null);
        }
    }

    function handleSimulateError(scenario: MockLoginScenario) {
        clearAuthNotice();
        setErrorMessage(getMockScenarioError(scenario));
    }

    function handleApiGoogleLogin() {
        setErrorMessage(null);
        setApiNotice(
            "Chưa thể gọi Google Sign-In native: đang chờ nhóm trưởng duyệt SDK Google Sign-In (dev build) và BE1 chốt package/SHA-1/client ID."
        );
    }

    const activeError = errorMessage ?? authNotice;

    return (
        <SafeAreaView style={styles.container}>
            <ScrollView
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
            >
                <View style={styles.hero}>
                    <View style={styles.logoCircle}>
                        <Ionicons
                            name="library-outline"
                            size={30}
                            color={colors.primary}
                        />
                    </View>
                    <Text style={styles.title}>Smart-Lib</Text>
                    <Text style={styles.subtitle}>
                        Mượn sách, in tài liệu tự phục vụ, không cần xếp hàng.
                    </Text>
                    <StatusBadge
                        label={
                            env.dataMode === "mock"
                                ? "Chế độ dữ liệu mẫu (mock)"
                                : "Chế độ API thật (api)"
                        }
                        tone={env.dataMode === "mock" ? "warning" : "info"}
                    />
                </View>

                <View style={styles.card}>
                    <Text style={styles.cardTitle}>
                        Đăng nhập bằng Google trường (UC-01)
                    </Text>
                    <Text style={styles.cardSubtitle}>
                        Hỗ trợ 2 vai trò Sinh viên và Giảng viên. Phiên đăng nhập
                        được lưu an toàn bằng SecureStore trên thiết bị.
                    </Text>

                    {activeError ? (
                        <View style={styles.errorBanner}>
                            <Ionicons
                                name="alert-circle-outline"
                                size={18}
                                color={colors.error}
                            />
                            <Text style={styles.errorText}>{activeError}</Text>
                        </View>
                    ) : null}

                    {apiNotice ? (
                        <View style={styles.infoBanner}>
                            <Ionicons
                                name="information-circle-outline"
                                size={18}
                                color={colors.info}
                            />
                            <Text style={styles.infoText}>{apiNotice}</Text>
                        </View>
                    ) : null}

                    {env.dataMode === "mock" ? (
                        <View style={styles.section}>
                            <Text style={styles.sectionLabel}>
                                Chọn vai trò đăng nhập thử nghiệm
                            </Text>

                            <AppButton
                                title="Đăng nhập Sinh viên"
                                loading={loadingRole === "student"}
                                disabled={loadingRole !== null}
                                onPress={() => handleMockLogin("student")}
                            />

                            <Pressable
                                accessibilityRole="button"
                                disabled={loadingRole !== null}
                                onPress={() => handleMockLogin("lecturer")}
                                style={({ pressed }) => [
                                    styles.secondaryButton,
                                    (loadingRole !== null || pressed) &&
                                        styles.dimmed,
                                ]}
                            >
                                <Ionicons
                                    name="school-outline"
                                    size={18}
                                    color={colors.primary}
                                />
                                <Text style={styles.secondaryButtonText}>
                                    Đăng nhập Giảng viên
                                </Text>
                            </Pressable>

                            <View style={styles.divider} />

                            <Text style={styles.sectionLabel}>
                                Mô phỏng các tình huống lỗi (test UC-01)
                            </Text>

                            <View style={styles.chipWrap}>
                                {ERROR_SCENARIOS.map((item) => (
                                    <Pressable
                                        key={item.id}
                                        accessibilityRole="button"
                                        onPress={() =>
                                            handleSimulateError(item.id)
                                        }
                                        style={({ pressed }) => [
                                            styles.chip,
                                            pressed && styles.dimmed,
                                        ]}
                                    >
                                        <Text style={styles.chipText}>
                                            {item.label}
                                        </Text>
                                    </Pressable>
                                ))}
                            </View>
                        </View>
                    ) : (
                        <View style={styles.section}>
                            <Pressable
                                accessibilityRole="button"
                                onPress={handleApiGoogleLogin}
                                style={({ pressed }) => [
                                    styles.googleButton,
                                    pressed && styles.dimmed,
                                ]}
                            >
                                <Ionicons
                                    name="logo-google"
                                    size={20}
                                    color={colors.primary}
                                />
                                <Text style={styles.googleButtonText}>
                                    Tiếp tục với Google
                                </Text>
                            </Pressable>

                            <Text style={styles.helperText}>
                                Khi có OAuth client ID và dev build, nút này sẽ
                                lấy ID token và gọi POST /auth/google.
                            </Text>
                        </View>
                    )}
                </View>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    loadingContainer: {
        flex: 1,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
    },
    loadingText: {
        color: colors.primaryLight,
        fontSize: fontSize.sm,
    },
    container: {
        flex: 1,
        backgroundColor: colors.primary,
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: "center",
        padding: spacing.lg,
        gap: spacing.lg,
    },
    hero: {
        gap: spacing.xs,
        alignItems: "flex-start",
    },
    logoCircle: {
        width: 56,
        height: 56,
        borderRadius: radius.lg,
        backgroundColor: colors.surface,
        alignItems: "center",
        justifyContent: "center",
        marginBottom: spacing.xs,
    },
    title: {
        color: colors.surface,
        fontSize: fontSize.hero,
        fontWeight: "800",
    },
    subtitle: {
        color: colors.primaryLight,
        fontSize: fontSize.md,
        lineHeight: 22,
        marginBottom: spacing.xs,
    },
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.xl,
        padding: spacing.lg,
        gap: spacing.md,
    },
    cardTitle: {
        color: colors.text,
        fontSize: fontSize.lg,
        fontWeight: "700",
    },
    cardSubtitle: {
        color: colors.textSecondary,
        fontSize: fontSize.sm,
        lineHeight: 20,
    },
    errorBanner: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: spacing.xs,
        backgroundColor: "#FEE2E2",
        borderRadius: radius.md,
        padding: spacing.sm,
    },
    errorText: {
        flex: 1,
        color: colors.error,
        fontSize: fontSize.xs,
        lineHeight: 18,
        fontWeight: "600",
    },
    infoBanner: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: spacing.xs,
        backgroundColor: colors.primaryLight,
        borderRadius: radius.md,
        padding: spacing.sm,
    },
    infoText: {
        flex: 1,
        color: colors.primary,
        fontSize: fontSize.xs,
        lineHeight: 18,
    },
    section: {
        gap: spacing.sm,
    },
    sectionLabel: {
        color: colors.text,
        fontSize: fontSize.xs,
        fontWeight: "700",
        textTransform: "uppercase",
        letterSpacing: 0.4,
    },
    secondaryButton: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.xs,
        borderWidth: 1.5,
        borderColor: colors.primary,
        borderRadius: radius.md,
        paddingVertical: spacing.md,
        backgroundColor: colors.surface,
    },
    secondaryButtonText: {
        color: colors.primary,
        fontSize: fontSize.md,
        fontWeight: "700",
    },
    divider: {
        height: 1,
        backgroundColor: colors.border,
        marginVertical: spacing.xs,
    },
    chipWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: spacing.xs,
    },
    chip: {
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceSecondary,
        borderRadius: radius.full,
        paddingHorizontal: spacing.sm + 4,
        paddingVertical: spacing.xs + 2,
    },
    chipText: {
        color: colors.textSecondary,
        fontSize: fontSize.xs,
        fontWeight: "600",
    },
    googleButton: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.sm,
        borderWidth: 1.5,
        borderColor: colors.primary,
        borderRadius: radius.md,
        paddingVertical: spacing.md,
        backgroundColor: colors.surface,
    },
    googleButtonText: {
        color: colors.primary,
        fontSize: fontSize.md,
        fontWeight: "700",
    },
    helperText: {
        color: colors.textSecondary,
        fontSize: fontSize.xs,
        lineHeight: 18,
    },
    dimmed: {
        opacity: 0.6,
    },
});
