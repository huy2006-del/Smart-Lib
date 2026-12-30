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
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { useAuth } from "../../../src/feature/auth/AuthContext";
import { env } from "../../../src/shared/config/env";
import ConsentCard from "../components/ConsentCard";
import QrPassCard from "../components/QrPassCard";
import {
    useAcceptConsent,
    useCampusesList,
    useMyProfile,
    useWithdrawConsent,
} from "../hooks/useAuthQueries";
import {
    formatLinkedCardSummary,
    getAuthErrorMessage,
    mapAccountStatusLabel,
    mapBlockReasonLabel,
    mapCodeFieldLabel,
    mapUserGroupLabel,
} from "../services/auth.service";
import { useAuthFlowState } from "../state/useAuthFlowState";
import { authColors, authFontSize, authRadius, authSpacing } from "../theme";
import DataRightsSection from "./DataRightsSection";

function getInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "SL";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function ProfileScreen() {
    const router = useRouter();
    const {
        user,
        networkNotice,
        applyProfileFromServer,
        simulateConsentVersionChange,
        simulateExpiredSession,
        signOut,
    } = useAuth();

    const { activeSheet, setActiveSheet, deleteReason, setDeleteReason } =
        useAuthFlowState();

    const profileQuery = useMyProfile(user?.id, user?.role, Boolean(user));
    const campusesQuery = useCampusesList(Boolean(user));
    const acceptMutation = useAcceptConsent(user?.id, user?.role);
    const withdrawMutation = useWithdrawConsent(user?.id, user?.role);

    const [consentError, setConsentError] = useState<string | null>(null);
    const [menuNotice, setMenuNotice] = useState<string | null>(null);
    const [signingOut, setSigningOut] = useState(false);

    const profile = profileQuery.data;
    const displayName = profile?.user.full_name ?? user?.name ?? "Bạn đọc";
    const displayEmail = profile?.user.email ?? user?.email ?? "—";
    const studentCode = profile?.user.student_code ?? user?.studentCode ?? "—";
    const status = profile?.user.status ?? user?.status ?? "ACTIVE";
    const isActive = status === "ACTIVE";
    const canBorrow = profile?.can_borrow ?? user?.canBorrow ?? false;
    const canPrint = profile?.can_print ?? user?.canPrint ?? false;
    const consentRequired =
        profile?.consent_required ?? user?.consentRequired ?? false;
    const consentVersion =
        profile?.consent_version ?? user?.consentVersion ?? "v1.0";
    const blockReasons = profile?.borrow_block_reasons ?? [];
    const homeCampusId = profile?.user.home_campus_id ?? user?.homeCampusId;
    const campusName =
        campusesQuery.data?.find((c) => c.id === homeCampusId)?.name ??
        (homeCampusId ? "Cơ sở chính" : "—");
    const linkedCardText = formatLinkedCardSummary(profile?.cards);

    const effectiveUserGroup =
        profile?.user.user_group ?? user?.userGroup ?? "STUDENT";
    const codeFieldLabel = mapCodeFieldLabel(effectiveUserGroup);
    const userGroupLabel = mapUserGroupLabel(effectiveUserGroup);

    async function handleAcceptConsent() {
        if (acceptMutation.isPending) return;
        setConsentError(null);

        try {
            // Gọi POST /me/consents rồi gọi lại GET /me để cập nhật quyền thật từ BE.
            const updatedProfile =
                await acceptMutation.mutateAsync(consentVersion);
            applyProfileFromServer(updatedProfile);
        } catch (error) {
            setConsentError(getAuthErrorMessage(error));
        }
    }

    async function handleWithdrawConsent() {
        if (withdrawMutation.isPending) return;
        setConsentError(null);

        try {
            const updatedProfile = await withdrawMutation.mutateAsync();
            applyProfileFromServer(updatedProfile);
        } catch (error) {
            setConsentError(getAuthErrorMessage(error));
        }
    }

    async function handleSimulateVersionBump() {
        setActiveSheet("none");
        await simulateConsentVersionChange();
    }

    async function handleSignOut() {
        if (signingOut) return;
        setSigningOut(true);
        try {
            await signOut();
        } finally {
            setSigningOut(false);
        }
    }

    const sheetTitle =
        activeSheet === "qr"
            ? "Mã QR thư viện"
            : activeSheet === "consent"
              ? "Đồng ý xử lý dữ liệu"
              : "Dữ liệu cá nhân";

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={styles.content}
        >
            {/* Thẻ banner xanh teal có họa tiết trang sách mờ như ảnh mẫu */}
            <View style={styles.heroBanner}>
                <View pointerEvents="none" style={styles.heroBgSvg}>
                    <Svg
                        width="100%"
                        height="100%"
                        viewBox="0 0 360 128"
                        preserveAspectRatio="none"
                    >
                        <Defs>
                            <LinearGradient
                                id="heroGrad"
                                x1="0"
                                y1="0"
                                x2="1"
                                y2="1"
                            >
                                <Stop offset="0" stopColor="#0D7571" />
                                <Stop offset="1" stopColor="#064D4B" />
                            </LinearGradient>
                        </Defs>
                        <Path
                            d="M0,0 H360 V128 H0 Z"
                            fill="url(#heroGrad)"
                        />
                        {/* Đường cong trang sách mở trang trí */}
                        <Path
                            d="M235,128 Q265,78 308,108 Q330,68 360,82"
                            fill="none"
                            stroke="rgba(255,255,255,0.22)"
                            strokeWidth={1.6}
                        />
                        <Path
                            d="M250,128 Q276,68 308,108 Q336,56 360,70"
                            fill="none"
                            stroke="rgba(255,255,255,0.16)"
                            strokeWidth={1.2}
                        />
                        <Path
                            d="M268,128 Q286,58 308,108 Q340,42 360,55"
                            fill="none"
                            stroke="rgba(255,255,255,0.12)"
                            strokeWidth={1}
                        />
                        <Path
                            d="M298,128 C302,110 306,104 308,108"
                            fill="none"
                            stroke="rgba(255,255,255,0.35)"
                            strokeWidth={1.5}
                        />
                    </Svg>
                </View>

                <View style={styles.heroContent}>
                    <View style={styles.avatar}>
                        <Text style={styles.avatarText}>
                            {getInitials(displayName)}
                        </Text>
                    </View>

                    <View style={styles.heroDivider} />

                    <View style={styles.heroInfo}>
                        <Text style={styles.heroName} numberOfLines={1}>
                            {displayName}
                        </Text>
                        <Text style={styles.heroEmail} numberOfLines={1}>
                            {displayEmail}
                        </Text>
                        <View style={styles.statusPill}>
                            <View
                                style={[
                                    styles.statusDot,
                                    {
                                        backgroundColor: isActive
                                            ? "#E6F7F5"
                                            : "#FECACA",
                                    },
                                ]}
                            />
                            <Text style={styles.statusPillText}>
                                {mapAccountStatusLabel(status)}
                            </Text>
                        </View>
                    </View>
                </View>
            </View>

            {/* Lưới thông tin 2x2 */}
            <View style={styles.gridCard}>
                <View style={styles.gridRow}>
                    <View style={[styles.gridCell, styles.gridCellRightBorder]}>
                        <Ionicons
                            name="school-outline"
                            size={20}
                            color={authColors.primary}
                        />
                        <View style={styles.gridMeta}>
                            <Text style={styles.gridLabel}>
                                {codeFieldLabel}
                            </Text>
                            <Text style={styles.gridValue} numberOfLines={1}>
                                {studentCode}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.gridCell}>
                        <Ionicons
                            name="person-outline"
                            size={20}
                            color={authColors.primary}
                        />
                        <View style={styles.gridMeta}>
                            <Text style={styles.gridLabel}>Nhóm</Text>
                            <Text style={styles.gridValue} numberOfLines={1}>
                                {userGroupLabel}
                            </Text>
                        </View>
                    </View>
                </View>

                <View style={styles.gridHorizontalDivider} />

                <View style={styles.gridRow}>
                    <View style={[styles.gridCell, styles.gridCellRightBorder]}>
                        <Ionicons
                            name="business-outline"
                            size={20}
                            color={authColors.primary}
                        />
                        <View style={styles.gridMeta}>
                            <Text style={styles.gridLabel}>Cơ sở chính</Text>
                            <Text style={styles.gridValue} numberOfLines={1}>
                                {campusName}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.gridCell}>
                        <Ionicons
                            name="card-outline"
                            size={20}
                            color={authColors.primary}
                        />
                        <View style={styles.gridMeta}>
                            <Text style={styles.gridLabel}>Thẻ liên kết</Text>
                            <Text style={styles.gridValue} numberOfLines={1}>
                                {linkedCardText}
                            </Text>
                        </View>
                    </View>
                </View>
            </View>

            {/* Cảnh báo mất kết nối mạng nếu có */}
            {networkNotice ? (
                <View style={styles.permissionAlertCard}>
                    <Ionicons
                        name="cloud-offline-outline"
                        size={18}
                        color={authColors.warning}
                    />
                    <View style={styles.permissionAlertBody}>
                        <Text style={styles.permissionAlertTitle}>
                            Mất kết nối mạng
                        </Text>
                        <Text style={styles.permissionAlertText}>
                            {networkNotice}
                        </Text>
                    </View>
                </View>
            ) : null}

            {/* Trạng thái tải / lỗi GET /me */}
            {profileQuery.isLoading && !profile ? (
                <View style={styles.loadingCard}>
                    <ActivityIndicator color={authColors.primary} />
                    <Text style={styles.loadingText}>
                        Đang đồng bộ quyền từ máy chủ (GET /me)...
                    </Text>
                </View>
            ) : profileQuery.isError ? (
                <View style={styles.errorCard}>
                    <Text style={styles.errorText}>
                        {getAuthErrorMessage(profileQuery.error)}
                    </Text>
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => void profileQuery.refetch()}
                        style={styles.retryButton}
                    >
                        <Text style={styles.retryText}>Thử lại</Text>
                    </Pressable>
                </View>
            ) : null}

            {/* Hiển thị rõ quyền mượn/in thật từ GET /me khi đang bị hạn chế */}
            {!canBorrow || !canPrint || blockReasons.length > 0 ? (
                <View style={styles.permissionAlertCard}>
                    <Ionicons
                        name="warning-outline"
                        size={18}
                        color={authColors.warning}
                    />
                    <View style={styles.permissionAlertBody}>
                        <Text style={styles.permissionAlertTitle}>
                            Quyền hiện tại: {canBorrow ? "Mượn ✓" : "Mượn ✕"} ·{" "}
                            {canPrint ? "In ✓" : "In ✕"}
                        </Text>
                        {blockReasons.map((reason) => (
                            <Text
                                key={reason}
                                style={styles.permissionAlertText}
                            >
                                • {mapBlockReasonLabel(reason)}
                            </Text>
                        ))}
                    </View>
                </View>
            ) : null}

            {/* Thẻ nổi bật: Mã QR thư viện */}
            <Pressable
                accessibilityRole="button"
                onPress={() => {
                    setMenuNotice(null);
                    setActiveSheet("qr");
                }}
                style={({ pressed }) => [
                    styles.qrCard,
                    pressed && styles.pressed,
                ]}
            >
                <View style={styles.qrIconBox}>
                    <Ionicons
                        name="scan-outline"
                        size={24}
                        color={authColors.primary}
                    />
                </View>

                <View style={styles.qrDivider} />

                <View style={styles.qrMeta}>
                    <Text style={styles.qrTitle}>Mã QR thư viện</Text>
                    <Text style={styles.qrSubtitle}>Mã động thay thẻ</Text>
                </View>

                <View style={styles.qrArrowCircle}>
                    <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={authColors.surface}
                    />
                </View>
            </Pressable>

            {/* Nhóm menu chức năng */}
            <View style={styles.menuCard}>
                <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                        setMenuNotice(null);
                        setActiveSheet("consent");
                    }}
                    style={({ pressed }) => [
                        styles.menuRow,
                        pressed && styles.rowPressed,
                    ]}
                >
                    <Ionicons
                        name="shield-outline"
                        size={22}
                        color={authColors.primary}
                    />
                    <View style={styles.menuMeta}>
                        <Text style={styles.menuTitle}>
                            Đồng ý xử lý dữ liệu
                        </Text>
                        <Text
                            style={[
                                styles.menuSubtitle,
                                consentRequired && styles.menuSubtitleWarning,
                            ]}
                        >
                            {consentRequired
                                ? `Cần đồng ý (${consentVersion})`
                                : `Đã đồng ý (${consentVersion})`}
                        </Text>
                    </View>
                    <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={authColors.textSecondary}
                    />
                </Pressable>

                <View style={styles.menuDivider} />

                <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                        setMenuNotice(null);
                        setActiveSheet("data");
                    }}
                    style={({ pressed }) => [
                        styles.menuRow,
                        pressed && styles.rowPressed,
                    ]}
                >
                    <Ionicons
                        name="person-outline"
                        size={22}
                        color={authColors.primary}
                    />
                    <View style={styles.menuMeta}>
                        <Text style={styles.menuTitle}>Dữ liệu cá nhân</Text>
                        <Text style={styles.menuSubtitle}>
                            Xuất dữ liệu · Yêu cầu xóa
                        </Text>
                    </View>
                    <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={authColors.textSecondary}
                    />
                </Pressable>

                <View style={styles.menuDivider} />

                <Pressable
                    accessibilityRole="button"
                    onPress={() =>
                        setMenuNotice(
                            "Mục Thông báo (UC-09) do TV4 phụ trách — đang được tích hợp ở tab Ví."
                        )
                    }
                    style={({ pressed }) => [
                        styles.menuRow,
                        pressed && styles.rowPressed,
                    ]}
                >
                    <Ionicons
                        name="notifications-outline"
                        size={22}
                        color={authColors.primary}
                    />
                    <View style={styles.menuMeta}>
                        <Text style={styles.menuTitle}>Thông báo</Text>
                        <Text style={styles.menuSubtitle}>
                            Nhắc hạn trả sách
                        </Text>
                    </View>
                    <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={authColors.textSecondary}
                    />
                </Pressable>

                <View style={styles.menuDivider} />

                <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                        setMenuNotice(null);
                        router.push("/(tabs)/printing");
                    }}
                    style={({ pressed }) => [
                        styles.menuRow,
                        pressed && styles.rowPressed,
                    ]}
                >
                    <Ionicons
                        name="warning-outline"
                        size={22}
                        color={authColors.primary}
                    />
                    <View style={styles.menuMeta}>
                        <Text style={styles.menuTitle}>Báo sự cố</Text>
                        <Text style={styles.menuSubtitle}>
                            Lệnh in hoặc giao dịch
                        </Text>
                    </View>
                    <Ionicons
                        name="chevron-forward"
                        size={18}
                        color={authColors.textSecondary}
                    />
                </Pressable>
            </View>

            {menuNotice ? (
                <View style={styles.infoNote}>
                    <Ionicons
                        name="information-circle-outline"
                        size={16}
                        color={authColors.primary}
                    />
                    <Text style={styles.infoNoteText}>{menuNotice}</Text>
                </View>
            ) : null}

            {/* Nút Đăng xuất riêng */}
            <Pressable
                accessibilityRole="button"
                disabled={signingOut}
                onPress={() => void handleSignOut()}
                style={({ pressed }) => [
                    styles.logoutCard,
                    (signingOut || pressed) && styles.pressed,
                ]}
            >
                <Ionicons
                    name="log-out-outline"
                    size={22}
                    color={authColors.error}
                />
                <Text style={styles.logoutText}>
                    {signingOut ? "Đang đăng xuất..." : "Đăng xuất"}
                </Text>
            </Pressable>

            {env.dataMode === "mock" ? (
                <Pressable
                    accessibilityRole="button"
                    onPress={() => void simulateExpiredSession()}
                    style={styles.mockSessionLink}
                >
                    <Text style={styles.mockSessionLinkText}>
                        Mô phỏng phiên hết hạn (test mock)
                    </Text>
                </Pressable>
            ) : null}

            {/* Modal chi tiết QR / Đồng ý / Dữ liệu cá nhân */}
            <Modal
                visible={activeSheet !== "none"}
                animationType="slide"
                onRequestClose={() => setActiveSheet("none")}
            >
                <SafeAreaView style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Đóng"
                            onPress={() => setActiveSheet("none")}
                            style={styles.modalCloseButton}
                        >
                            <Ionicons
                                name="arrow-back"
                                size={22}
                                color={authColors.text}
                            />
                        </Pressable>
                        <Text style={styles.modalTitle}>{sheetTitle}</Text>
                        <View style={styles.modalHeaderSpacer} />
                    </View>

                    <ScrollView contentContainerStyle={styles.modalContent}>
                        {activeSheet === "qr" ? (
                            <QrPassCard accountActive={isActive} />
                        ) : activeSheet === "consent" ? (
                            <ConsentCard
                                consentVersion={consentVersion}
                                consentRequired={consentRequired}
                                isAccepting={acceptMutation.isPending}
                                isWithdrawing={withdrawMutation.isPending}
                                errorMessage={consentError}
                                onAccept={() => void handleAcceptConsent()}
                                onWithdraw={() => void handleWithdrawConsent()}
                                onSimulateVersionBump={() =>
                                    void handleSimulateVersionBump()
                                }
                            />
                        ) : activeSheet === "data" ? (
                            <DataRightsSection
                                userId={user?.id}
                                role={user?.role ?? "student"}
                                deleteReason={deleteReason}
                                onChangeReason={setDeleteReason}
                            />
                        ) : null}
                    </ScrollView>
                </SafeAreaView>
            </Modal>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: authColors.background,
    },
    content: {
        padding: authSpacing.md,
        gap: authSpacing.md,
        paddingBottom: authSpacing.xl,
    },
    heroBanner: {
        borderRadius: authRadius.xl,
        overflow: "hidden",
        backgroundColor: authColors.primary,
        minHeight: 124,
        justifyContent: "center",
    },
    heroBgSvg: {
        position: "absolute",
        top: 0,
        right: 0,
        bottom: 0,
        left: 0,
    },
    heroContent: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: authSpacing.lg,
        paddingHorizontal: authSpacing.md + 4,
        gap: authSpacing.md,
    },
    avatar: {
        width: 64,
        height: 64,
        borderRadius: authRadius.full,
        backgroundColor: "#F8F1E3",
        alignItems: "center",
        justifyContent: "center",
    },
    avatarText: {
        color: authColors.primary,
        fontSize: authFontSize.xl,
        fontWeight: "800",
    },
    heroDivider: {
        width: 1,
        height: 68,
        backgroundColor: "rgba(255,255,255,0.28)",
    },
    heroInfo: {
        flex: 1,
        gap: 4,
    },
    heroName: {
        color: authColors.surface,
        fontSize: authFontSize.xl,
        fontWeight: "800",
    },
    heroEmail: {
        color: "rgba(255,255,255,0.9)",
        fontSize: authFontSize.xs + 1,
    },
    statusPill: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        alignSelf: "flex-start",
        marginTop: 4,
        paddingHorizontal: authSpacing.sm + 2,
        paddingVertical: 4,
        borderRadius: authRadius.full,
        backgroundColor: "rgba(255,255,255,0.16)",
        borderWidth: 1,
        borderColor: "rgba(255,255,255,0.28)",
    },
    statusDot: {
        width: 7,
        height: 7,
        borderRadius: authRadius.full,
    },
    statusPillText: {
        color: authColors.surface,
        fontSize: authFontSize.xs,
        fontWeight: "600",
    },
    gridCard: {
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        overflow: "hidden",
    },
    gridRow: {
        flexDirection: "row",
    },
    gridCell: {
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.sm,
        paddingHorizontal: authSpacing.md,
        paddingVertical: authSpacing.md - 2,
    },
    gridCellRightBorder: {
        borderRightWidth: 1,
        borderRightColor: authColors.divider,
    },
    gridHorizontalDivider: {
        height: 1,
        backgroundColor: authColors.divider,
    },
    gridMeta: {
        flex: 1,
        gap: 2,
    },
    gridLabel: {
        fontSize: 11,
        color: authColors.textSecondary,
    },
    gridValue: {
        fontSize: authFontSize.sm,
        fontWeight: "700",
        color: authColors.text,
    },
    loadingCard: {
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.sm,
        backgroundColor: authColors.surface,
        borderRadius: authRadius.md,
        borderWidth: 1,
        borderColor: authColors.border,
        padding: authSpacing.sm + 2,
    },
    loadingText: {
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
    },
    errorCard: {
        backgroundColor: authColors.errorBg,
        borderRadius: authRadius.md,
        borderWidth: 1,
        borderColor: authColors.errorBorder,
        padding: authSpacing.sm + 2,
        alignItems: "center",
        gap: authSpacing.xs,
    },
    errorText: {
        color: authColors.error,
        fontSize: authFontSize.xs,
        textAlign: "center",
    },
    retryButton: {
        borderWidth: 1,
        borderColor: authColors.error,
        borderRadius: authRadius.full,
        paddingHorizontal: authSpacing.md,
        paddingVertical: 4,
    },
    retryText: {
        color: authColors.error,
        fontSize: authFontSize.xs,
        fontWeight: "700",
    },
    permissionAlertCard: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: authSpacing.xs,
        backgroundColor: authColors.warningBg,
        borderRadius: authRadius.md,
        padding: authSpacing.sm + 2,
    },
    permissionAlertBody: {
        flex: 1,
        gap: 2,
    },
    permissionAlertTitle: {
        fontSize: authFontSize.xs,
        fontWeight: "700",
        color: authColors.warning,
    },
    permissionAlertText: {
        fontSize: authFontSize.xs,
        color: authColors.warning,
        lineHeight: 17,
    },
    qrCard: {
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        paddingHorizontal: authSpacing.md,
        paddingVertical: authSpacing.md - 2,
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.md - 2,
    },
    qrIconBox: {
        width: 48,
        height: 48,
        borderRadius: authRadius.md,
        backgroundColor: authColors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    qrDivider: {
        width: 1,
        height: 36,
        backgroundColor: authColors.divider,
    },
    qrMeta: {
        flex: 1,
        gap: 2,
    },
    qrTitle: {
        fontSize: authFontSize.md,
        fontWeight: "700",
        color: authColors.text,
    },
    qrSubtitle: {
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
    },
    qrArrowCircle: {
        width: 30,
        height: 30,
        borderRadius: authRadius.full,
        backgroundColor: authColors.primary,
        alignItems: "center",
        justifyContent: "center",
    },
    menuCard: {
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        overflow: "hidden",
    },
    menuRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.md - 2,
        paddingHorizontal: authSpacing.md,
        paddingVertical: authSpacing.md - 2,
    },
    rowPressed: {
        backgroundColor: authColors.surfaceMuted,
    },
    menuDivider: {
        height: 1,
        backgroundColor: authColors.divider,
        marginLeft: 52,
    },
    menuMeta: {
        flex: 1,
        gap: 2,
    },
    menuTitle: {
        fontSize: authFontSize.sm + 1,
        fontWeight: "700",
        color: authColors.text,
    },
    menuSubtitle: {
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
    },
    menuSubtitleWarning: {
        color: authColors.warning,
        fontWeight: "600",
    },
    infoNote: {
        flexDirection: "row",
        alignItems: "flex-start",
        gap: authSpacing.xs,
        backgroundColor: authColors.primaryLight,
        borderRadius: authRadius.md,
        padding: authSpacing.sm,
    },
    infoNoteText: {
        flex: 1,
        fontSize: authFontSize.xs,
        color: authColors.primary,
        lineHeight: 17,
    },
    logoutCard: {
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        paddingHorizontal: authSpacing.md,
        paddingVertical: authSpacing.md,
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.sm + 2,
    },
    logoutText: {
        color: authColors.error,
        fontSize: authFontSize.md,
        fontWeight: "700",
    },
    mockSessionLink: {
        alignItems: "center",
        paddingVertical: authSpacing.xs,
    },
    mockSessionLinkText: {
        fontSize: 11,
        color: authColors.textSecondary,
        textDecorationLine: "underline",
    },
    modalContainer: {
        flex: 1,
        backgroundColor: authColors.background,
    },
    modalHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: authSpacing.md,
        paddingVertical: authSpacing.sm + 2,
        borderBottomWidth: 1,
        borderBottomColor: authColors.border,
        backgroundColor: authColors.background,
    },
    modalCloseButton: {
        width: 36,
        height: 36,
        borderRadius: authRadius.full,
        alignItems: "center",
        justifyContent: "center",
    },
    modalTitle: {
        fontSize: authFontSize.lg,
        fontWeight: "700",
        color: authColors.text,
    },
    modalHeaderSpacer: {
        width: 36,
    },
    modalContent: {
        padding: authSpacing.md,
        paddingBottom: authSpacing.xl,
    },
    pressed: {
        opacity: 0.72,
    },
});
