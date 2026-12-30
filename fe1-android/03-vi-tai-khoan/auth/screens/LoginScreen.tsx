import { useState } from "react";
import {
    ActivityIndicator,
    Image,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Path } from "react-native-svg";
import { useAuth } from "../../../src/feature/auth/AuthContext";
import { env } from "../../../src/shared/config/env";
import GoogleLogo from "../components/GoogleLogo";
import StatusBadge from "../components/StatusBadge";
import { getMockScenarioError } from "../mocks/auth.mock";
import { getAuthErrorMessage } from "../services/auth.service";
import { authColors, authFontSize, authRadius, authSpacing } from "../theme";
import type { AuthRole, MockLoginScenario } from "../types/auth";

const loginBooksImage = require("../assets/login-books.png");

const ERROR_SCENARIOS: { id: MockLoginScenario; label: string }[] = [
    { id: "CANCELLED", label: "Hủy Google" },
    { id: "DOMAIN_NOT_ALLOWED", label: "Sai domain" },
    { id: "ACCOUNT_LOCKED", label: "Tài khoản khóa" },
    { id: "SESSION_EXPIRED", label: "Phiên hết hạn" },
];

// Chỉ hiển thị công cụ đăng nhập thử trong mock / dev build, ẩn ở bản production.
const IS_DEV_LOGIN_ENABLED =
    __DEV__ || process.env.EXPO_PUBLIC_ENABLE_DEV_LOGIN === "true";
const SHOW_TEST_TOOLS = env.dataMode === "mock" || IS_DEV_LOGIN_ENABLED;

// Dùng font hệ thống hỗ trợ đầy đủ dấu tiếng Việt trên Web, Android và iOS.
const HEADING_FONT = Platform.select({
    ios: "System",
    android: "sans-serif",
    default: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
});

export default function LoginScreen() {
    const {
        sessionStatus,
        authNotice,
        networkNotice,
        clearAuthNotice,
        clearNetworkNotice,
        retryRestoreSession,
        signInMock,
        signInWithDevLogin,
    } = useAuth();

    const [mockRole, setMockRole] = useState<AuthRole>("student");
    const [mockRequireConsent, setMockRequireConsent] = useState(false);
    const [showTestPanel, setShowTestPanel] = useState(false);

    const [devEmail, setDevEmail] = useState("");
    const [devFullName, setDevFullName] = useState("");
    const [isBusy, setIsBusy] = useState(false);

    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const [infoMessage, setInfoMessage] = useState<string | null>(null);

    if (sessionStatus === "loading") {
        return (
            <SafeAreaView style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={authColors.primary} />
                <Text style={styles.loadingText}>
                    Đang kiểm tra phiên đăng nhập...
                </Text>
            </SafeAreaView>
        );
    }

    // Một nút Google chung cho cả sinh viên và giảng viên.
    function handleGooglePress() {
        if (isBusy) return;
        setErrorMessage(null);
        setInfoMessage(null);
        clearAuthNotice();
        clearNetworkNotice();

        if (env.dataMode === "mock") {
            setIsBusy(true);
            try {
                signInMock(mockRole, { requireConsent: mockRequireConsent });
            } catch (error) {
                setErrorMessage(getAuthErrorMessage(error));
            } finally {
                setIsBusy(false);
            }
            return;
        }

        setInfoMessage(
            SHOW_TEST_TOOLS
                ? "Google Sign-In thật sẽ được tích hợp sau khi BE1 cung cấp cấu hình OAuth. Hiện có thể dùng đăng nhập thử dev-login bên dưới."
                : "Google Sign-In đang được cấu hình. Vui lòng thử lại sau hoặc liên hệ thư viện."
        );
        if (SHOW_TEST_TOOLS) {
            setShowTestPanel(true);
        }
    }

    async function handleDevLogin() {
        if (isBusy) return;
        setErrorMessage(null);
        setInfoMessage(null);
        clearAuthNotice();
        clearNetworkNotice();
        setIsBusy(true);

        try {
            await signInWithDevLogin(devEmail, devFullName);
        } catch (error) {
            setErrorMessage(getAuthErrorMessage(error));
        } finally {
            setIsBusy(false);
        }
    }

    function handleSimulateError(scenario: MockLoginScenario) {
        clearAuthNotice();
        clearNetworkNotice();
        setInfoMessage(null);
        setErrorMessage(getMockScenarioError(scenario));
    }

    const activeError = errorMessage ?? authNotice;

    return (
        <SafeAreaView style={styles.container}>
            {/* Họa tiết góc xanh teal */}
            <View pointerEvents="none" style={styles.topLeftBlob}>
                <Svg width={140} height={130} viewBox="0 0 150 140">
                    <Path
                        d="M0,0 L125,0 C95,55 45,95 0,118 Z"
                        fill={authColors.primary}
                    />
                </Svg>
            </View>

            <View pointerEvents="none" style={styles.bottomRightBlob}>
                <Svg width={160} height={140} viewBox="0 0 170 150">
                    <Path
                        d="M170,150 L25,150 C60,92 115,48 170,22 Z"
                        fill={authColors.primary}
                    />
                </Svg>
            </View>

            <ScrollView
                contentContainerStyle={styles.scrollContent}
                keyboardShouldPersistTaps="handled"
            >
                <View style={styles.inner}>
                    {/* Thương hiệu UTH | Smart-Lib */}
                    <View style={styles.brandRow}>
                        <Text style={styles.brandUth}>UTH</Text>
                        <View style={styles.brandDivider} />
                        <Text style={styles.brandApp}>Smart-Lib</Text>
                    </View>

                    {/* Minh họa 3 quyển sách nền trong suốt, không còn viền khung */}
                    <View style={styles.illustrationWrap}>
                        <Image
                            source={loginBooksImage}
                            style={styles.illustration}
                            resizeMode="contain"
                            accessibilityIgnoresInvertColors
                        />
                    </View>

                    {/* Tiêu đề chính */}
                    <View style={styles.headlineBlock}>
                        <Text
                            style={[
                                styles.headline,
                                { fontFamily: HEADING_FONT },
                            ]}
                        >
                            {"Một thư viện,\nngàn kết nối."}
                        </Text>
                        <Text style={styles.subtitle}>
                            Mượn sách và in tài liệu dễ dàng.
                        </Text>
                    </View>

                    {/* Thông báo mất kết nối mạng (giữ phiên cũ để thử lại) */}
                    {networkNotice ? (
                        <View style={styles.networkBanner}>
                            <Ionicons
                                name="cloud-offline-outline"
                                size={18}
                                color={authColors.warning}
                            />
                            <View style={styles.networkBannerBody}>
                                <Text style={styles.networkText}>
                                    {networkNotice}
                                </Text>
                                <Pressable
                                    accessibilityRole="button"
                                    onPress={() => void retryRestoreSession()}
                                >
                                    <Text style={styles.retryLink}>
                                        Thử kết nối lại
                                    </Text>
                                </Pressable>
                            </View>
                        </View>
                    ) : null}

                    {/* Thông báo lỗi đăng nhập / tài khoản khóa */}
                    {activeError ? (
                        <View style={styles.errorBanner}>
                            <Ionicons
                                name="alert-circle-outline"
                                size={18}
                                color={authColors.error}
                            />
                            <Text style={styles.errorText}>{activeError}</Text>
                        </View>
                    ) : null}

                    {infoMessage ? (
                        <View style={styles.infoBanner}>
                            <Ionicons
                                name="information-circle-outline"
                                size={18}
                                color={authColors.primary}
                            />
                            <Text style={styles.infoText}>{infoMessage}</Text>
                        </View>
                    ) : null}

                    {/* Một nút Google chung cho sinh viên & giảng viên */}
                    <View style={styles.ctaBlock}>
                        <Pressable
                            accessibilityRole="button"
                            disabled={isBusy}
                            onPress={handleGooglePress}
                            style={({ pressed }) => [
                                styles.googleButton,
                                (isBusy || pressed) && styles.pressed,
                            ]}
                        >
                            {isBusy ? (
                                <ActivityIndicator color={authColors.primary} />
                            ) : (
                                <>
                                    <GoogleLogo size={22} />
                                    <Text style={styles.googleButtonText}>
                                        Tiếp tục với Google
                                    </Text>
                                </>
                            )}
                        </Pressable>

                        <Text style={styles.ctaCaption}>
                            Sử dụng tài khoản Google của trường.
                        </Text>
                    </View>

                    {/* Chân trang */}
                    <View style={styles.footerRow}>
                        <View style={styles.footerLine} />
                        <Text style={styles.footerText}>Thư viện UTH</Text>
                        <View style={styles.footerLine} />
                    </View>

                    {/* Công cụ kiểm thử: chỉ hiện trong mock / dev build, ẩn ở bản production */}
                    {SHOW_TEST_TOOLS ? (
                        <>
                            <Pressable
                                accessibilityRole="button"
                                onPress={() => setShowTestPanel((prev) => !prev)}
                                style={styles.testToggle}
                            >
                                <StatusBadge
                                    label={
                                        env.dataMode === "mock"
                                            ? "Kiểm thử (mock)"
                                            : "Đăng nhập thử (dev-login)"
                                    }
                                    tone="neutral"
                                />
                                <Ionicons
                                    name={
                                        showTestPanel
                                            ? "chevron-up-outline"
                                            : "chevron-down-outline"
                                    }
                                    size={16}
                                    color={authColors.textSecondary}
                                />
                            </Pressable>

                            {showTestPanel ? (
                                <View style={styles.testCard}>
                                    {env.dataMode === "mock" ? (
                                        <>
                                            <Text style={styles.testHeading}>
                                                Vai trò khi bấm &quot;Tiếp tục với
                                                Google&quot;
                                            </Text>
                                            <View style={styles.roleRow}>
                                                <Pressable
                                                    accessibilityRole="button"
                                                    onPress={() =>
                                                        setMockRole("student")
                                                    }
                                                    style={[
                                                        styles.roleChip,
                                                        mockRole ===
                                                            "student" &&
                                                            styles.roleChipActive,
                                                    ]}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.roleChipText,
                                                            mockRole ===
                                                                "student" &&
                                                                styles.roleChipTextActive,
                                                        ]}
                                                    >
                                                        Sinh viên
                                                    </Text>
                                                </Pressable>
                                                <Pressable
                                                    accessibilityRole="button"
                                                    onPress={() =>
                                                        setMockRole("lecturer")
                                                    }
                                                    style={[
                                                        styles.roleChip,
                                                        mockRole ===
                                                            "lecturer" &&
                                                            styles.roleChipActive,
                                                    ]}
                                                >
                                                    <Text
                                                        style={[
                                                            styles.roleChipText,
                                                            mockRole ===
                                                                "lecturer" &&
                                                                styles.roleChipTextActive,
                                                        ]}
                                                    >
                                                        Giảng viên
                                                    </Text>
                                                </Pressable>
                                            </View>

                                            <Pressable
                                                accessibilityRole="checkbox"
                                                accessibilityState={{
                                                    checked: mockRequireConsent,
                                                }}
                                                onPress={() =>
                                                    setMockRequireConsent(
                                                        (v) => !v
                                                    )
                                                }
                                                style={styles.checkboxRow}
                                            >
                                                <Ionicons
                                                    name={
                                                        mockRequireConsent
                                                            ? "checkbox"
                                                            : "square-outline"
                                                    }
                                                    size={18}
                                                    color={authColors.primary}
                                                />
                                                <Text
                                                    style={styles.checkboxText}
                                                >
                                                    Mô phỏng chưa đồng ý điều
                                                    khoản
                                                </Text>
                                            </Pressable>

                                            <Text style={styles.testHeading}>
                                                Mô phỏng lỗi đăng nhập
                                            </Text>
                                            <View style={styles.chipWrap}>
                                                {ERROR_SCENARIOS.map((item) => (
                                                    <Pressable
                                                        key={item.id}
                                                        accessibilityRole="button"
                                                        onPress={() =>
                                                            handleSimulateError(
                                                                item.id
                                                            )
                                                        }
                                                        style={
                                                            styles.scenarioChip
                                                        }
                                                    >
                                                        <Text
                                                            style={
                                                                styles.scenarioChipText
                                                            }
                                                        >
                                                            {item.label}
                                                        </Text>
                                                    </Pressable>
                                                ))}
                                            </View>

                                            <View style={styles.panelDivider} />
                                        </>
                                    ) : null}

                                    <Text style={styles.testHeading}>
                                        Đăng nhập bằng API dev-login (BE1)
                                    </Text>
                                    <TextInput
                                        value={devEmail}
                                        onChangeText={setDevEmail}
                                        placeholder="Email (vd: lan.gv@truong.edu.vn)"
                                        placeholderTextColor={
                                            authColors.textSecondary
                                        }
                                        autoCapitalize="none"
                                        keyboardType="email-address"
                                        style={styles.input}
                                    />
                                    <TextInput
                                        value={devFullName}
                                        onChangeText={setDevFullName}
                                        placeholder="Họ và tên (tùy chọn)"
                                        placeholderTextColor={
                                            authColors.textSecondary
                                        }
                                        style={styles.input}
                                    />
                                    <Pressable
                                        accessibilityRole="button"
                                        disabled={isBusy}
                                        onPress={() => void handleDevLogin()}
                                        style={({ pressed }) => [
                                            styles.devLoginButton,
                                            (isBusy || pressed) &&
                                                styles.pressed,
                                        ]}
                                    >
                                        {isBusy ? (
                                            <ActivityIndicator
                                                color={authColors.surface}
                                            />
                                        ) : (
                                            <Text
                                                style={
                                                    styles.devLoginButtonText
                                                }
                                            >
                                                Đăng nhập thử (POST
                                                /auth/dev-login)
                                            </Text>
                                        )}
                                    </Pressable>
                                </View>
                            ) : null}
                        </>
                    ) : null}
                </View>
            </ScrollView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    loadingContainer: {
        flex: 1,
        backgroundColor: authColors.background,
        alignItems: "center",
        justifyContent: "center",
        gap: authSpacing.sm,
    },
    loadingText: {
        color: authColors.textSecondary,
        fontSize: authFontSize.sm,
    },
    container: {
        flex: 1,
        backgroundColor: authColors.background,
    },
    topLeftBlob: {
        position: "absolute",
        top: 0,
        left: 0,
    },
    bottomRightBlob: {
        position: "absolute",
        bottom: 0,
        right: 0,
    },
    scrollContent: {
        flexGrow: 1,
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: authSpacing.lg,
        paddingVertical: authSpacing.lg,
    },
    inner: {
        width: "100%",
        maxWidth: 400,
        alignItems: "center",
        gap: 18,
    },
    brandRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
    },
    brandUth: {
        fontSize: 26,
        fontWeight: "800",
        color: authColors.primary,
        letterSpacing: 2.5,
    },
    brandDivider: {
        width: 1.5,
        height: 22,
        backgroundColor: authColors.primary,
        opacity: 0.65,
    },
    brandApp: {
        fontSize: 23,
        fontWeight: "700",
        color: authColors.primary,
        letterSpacing: -0.3,
    },
    illustrationWrap: {
        width: "100%",
        maxWidth: 270,
        aspectRatio: 800 / 571,
        alignItems: "center",
        justifyContent: "center",
        marginTop: 4,
    },
    illustration: {
        width: "100%",
        height: "100%",
    },
    headlineBlock: {
        alignItems: "center",
        gap: 8,
    },
    headline: {
        fontSize: 34,
        lineHeight: 42,
        fontWeight: "800",
        color: authColors.text,
        textAlign: "center",
        letterSpacing: -0.6,
    },
    subtitle: {
        fontSize: authFontSize.md,
        color: authColors.textSecondary,
        textAlign: "center",
        lineHeight: 22,
    },
    networkBanner: {
        width: "100%",
        flexDirection: "row",
        alignItems: "flex-start",
        gap: authSpacing.xs,
        backgroundColor: authColors.warningBg,
        borderWidth: 1,
        borderColor: "#F3DDA6",
        borderRadius: authRadius.md,
        padding: authSpacing.sm,
    },
    networkBannerBody: {
        flex: 1,
        gap: 4,
    },
    networkText: {
        color: authColors.warning,
        fontSize: authFontSize.xs,
        lineHeight: 18,
    },
    retryLink: {
        color: authColors.primary,
        fontSize: authFontSize.xs,
        fontWeight: "700",
        textDecorationLine: "underline",
    },
    errorBanner: {
        width: "100%",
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
        fontWeight: "600",
    },
    infoBanner: {
        width: "100%",
        flexDirection: "row",
        alignItems: "flex-start",
        gap: authSpacing.xs,
        backgroundColor: authColors.primaryLight,
        borderWidth: 1,
        borderColor: authColors.primaryBorder,
        borderRadius: authRadius.md,
        padding: authSpacing.sm,
    },
    infoText: {
        flex: 1,
        color: authColors.primary,
        fontSize: authFontSize.xs,
        lineHeight: 18,
    },
    ctaBlock: {
        width: "100%",
        alignItems: "center",
        gap: 10,
        marginTop: 4,
    },
    googleButton: {
        width: "100%",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 12,
        backgroundColor: authColors.surface,
        borderRadius: authRadius.full,
        borderWidth: 1,
        borderColor: "#DFD9CE",
        paddingVertical: 15,
        paddingHorizontal: authSpacing.lg,
        shadowColor: "#142322",
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 10,
        elevation: 3,
    },
    googleButtonText: {
        color: authColors.text,
        fontSize: authFontSize.md + 1,
        fontWeight: "700",
    },
    ctaCaption: {
        fontSize: authFontSize.sm,
        color: authColors.textSecondary,
    },
    footerRow: {
        width: "72%",
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.sm,
        marginTop: 6,
    },
    footerLine: {
        flex: 1,
        height: 1,
        backgroundColor: authColors.border,
    },
    footerText: {
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
        fontWeight: "500",
    },
    testToggle: {
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.xs,
        paddingVertical: 2,
    },
    testCard: {
        width: "100%",
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        padding: authSpacing.md,
        gap: authSpacing.sm,
        marginBottom: authSpacing.sm,
    },
    testHeading: {
        fontSize: authFontSize.xs,
        fontWeight: "700",
        color: authColors.text,
    },
    roleRow: {
        flexDirection: "row",
        gap: authSpacing.xs,
    },
    roleChip: {
        flex: 1,
        borderWidth: 1,
        borderColor: authColors.border,
        backgroundColor: authColors.surfaceMuted,
        borderRadius: authRadius.full,
        paddingVertical: authSpacing.xs + 2,
        alignItems: "center",
    },
    roleChipActive: {
        borderColor: authColors.primary,
        backgroundColor: authColors.primaryLight,
    },
    roleChipText: {
        fontSize: authFontSize.xs,
        fontWeight: "600",
        color: authColors.textSecondary,
    },
    roleChipTextActive: {
        color: authColors.primary,
        fontWeight: "700",
    },
    checkboxRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.xs,
    },
    checkboxText: {
        flex: 1,
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
        lineHeight: 17,
    },
    chipWrap: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: authSpacing.xs,
    },
    scenarioChip: {
        borderWidth: 1,
        borderColor: authColors.border,
        backgroundColor: authColors.surfaceMuted,
        borderRadius: authRadius.full,
        paddingHorizontal: authSpacing.sm + 2,
        paddingVertical: authSpacing.xs,
    },
    scenarioChipText: {
        color: authColors.textSecondary,
        fontSize: 11,
        fontWeight: "600",
    },
    panelDivider: {
        height: 1,
        backgroundColor: authColors.divider,
        marginVertical: authSpacing.xs,
    },
    input: {
        borderWidth: 1,
        borderColor: authColors.border,
        backgroundColor: authColors.surfaceMuted,
        borderRadius: authRadius.md,
        paddingHorizontal: authSpacing.sm + 2,
        paddingVertical: authSpacing.sm,
        fontSize: authFontSize.sm,
        color: authColors.text,
    },
    devLoginButton: {
        backgroundColor: authColors.primary,
        borderRadius: authRadius.full,
        paddingVertical: authSpacing.sm + 2,
        alignItems: "center",
    },
    devLoginButtonText: {
        color: authColors.surface,
        fontSize: authFontSize.xs,
        fontWeight: "700",
    },
    pressed: {
        opacity: 0.72,
    },
});
