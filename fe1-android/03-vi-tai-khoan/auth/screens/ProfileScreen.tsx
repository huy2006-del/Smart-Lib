import { useState } from "react";
import {
    ActivityIndicator,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "../../../src/feature/auth/AuthContext";
import { env } from "../../../src/shared/config/env";
import {
    colors,
    fontSize,
    radius,
    spacing,
} from "../../../src/shared/theme";
import ConsentCard from "../components/ConsentCard";
import QrPassCard from "../components/QrPassCard";
import StatusBadge from "../components/StatusBadge";
import {
    useAcceptConsent,
    useMyProfile,
    useWithdrawConsent,
} from "../hooks/useAuthQueries";
import {
    getAuthErrorMessage,
    mapAccountStatusLabel,
    mapBlockReasonLabel,
} from "../services/auth.service";
import { useAuthFlowState, type ProfileTab } from "../state/useAuthFlowState";
import DataRightsSection from "./DataRightsSection";

const TABS: { id: ProfileTab; label: string }[] = [
    { id: "overview", label: "Hồ sơ & QR" },
    { id: "consent", label: "Đồng ý" },
    { id: "data", label: "Dữ liệu" },
];

function getInitials(name: string): string {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "SL";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function ProfileScreen() {
    const {
        user,
        syncUserPermissions,
        simulateExpiredSession,
        signOut,
    } = useAuth();

    const {
        activeTab,
        setActiveTab,
        requestKind,
        setRequestKind,
        requestReason,
        setRequestReason,
    } = useAuthFlowState();

    const profileQuery = useMyProfile(user?.role, Boolean(user));
    const acceptMutation = useAcceptConsent();
    const withdrawMutation = useWithdrawConsent();

    const [consentError, setConsentError] = useState<string | null>(null);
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

    async function handleAcceptConsent() {
        if (acceptMutation.isPending) return;
        setConsentError(null);

        try {
            const res = await acceptMutation.mutateAsync(consentVersion);
            syncUserPermissions({
                consentRequired: !res.accepted,
                consentVersion: res.consent_version,
                canBorrow: isActive,
                canPrint: isActive,
            });
        } catch (error) {
            setConsentError(getAuthErrorMessage(error));
        }
    }

    async function handleWithdrawConsent() {
        if (withdrawMutation.isPending) return;
        setConsentError(null);

        try {
            const res = await withdrawMutation.mutateAsync();
            syncUserPermissions({
                consentRequired: res.withdrawn,
                canBorrow: res.can_borrow,
                canPrint: res.can_print,
            });
        } catch (error) {
            setConsentError(getAuthErrorMessage(error));
        }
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

    return (
        <ScrollView
            style={styles.container}
            contentContainerStyle={styles.content}
        >
            {/* Header hồ sơ */}
            <View style={styles.headerCard}>
                <View style={styles.headerTop}>
                    <View style={styles.avatar}>
                        <Text style={styles.avatarText}>
                            {getInitials(displayName)}
                        </Text>
                    </View>

                    <View style={styles.headerInfo}>
                        <Text style={styles.name}>{displayName}</Text>
                        <Text style={styles.email}>{displayEmail}</Text>
                        <View style={styles.badges}>
                            <StatusBadge
                                label={
                                    user?.role === "lecturer"
                                        ? "Giảng viên"
                                        : "Sinh viên"
                                }
                                tone="info"
                            />
                            <StatusBadge
                                label={mapAccountStatusLabel(status)}
                                tone={isActive ? "success" : "error"}
                            />
                            <StatusBadge
                                label={`Mã: ${studentCode}`}
                                tone="neutral"
                            />
                        </View>
                    </View>
                </View>

                <View style={styles.permissionRow}>
                    <View style={styles.permissionItem}>
                        <Ionicons
                            name={
                                canBorrow
                                    ? "checkmark-circle"
                                    : "close-circle"
                            }
                            size={18}
                            color={canBorrow ? colors.success : colors.error}
                        />
                        <Text style={styles.permissionText}>
                            {canBorrow ? "Được mượn sách" : "Tạm khóa mượn"}
                        </Text>
                    </View>

                    <View style={styles.permissionItem}>
                        <Ionicons
                            name={
                                canPrint
                                    ? "checkmark-circle"
                                    : "close-circle"
                            }
                            size={18}
                            color={canPrint ? colors.success : colors.error}
                        />
                        <Text style={styles.permissionText}>
                            {canPrint ? "Được in tài liệu" : "Tạm khóa in"}
                        </Text>
                    </View>
                </View>

                {blockReasons.length > 0 ? (
                    <View style={styles.blockBox}>
                        <Text style={styles.blockTitle}>
                            Lý do tạm khóa quyền:
                        </Text>
                        {blockReasons.map((reason) => (
                            <Text key={reason} style={styles.blockItem}>
                                • {mapBlockReasonLabel(reason)}
                            </Text>
                        ))}
                    </View>
                ) : null}
            </View>

            {/* Tab chuyển đổi trong màn Hồ sơ */}
            <View style={styles.tabBar}>
                {TABS.map((tab) => {
                    const selected = activeTab === tab.id;
                    return (
                        <Pressable
                            key={tab.id}
                            accessibilityRole="tab"
                            accessibilityState={{ selected }}
                            onPress={() => setActiveTab(tab.id)}
                            style={[styles.tab, selected && styles.tabActive]}
                        >
                            <Text
                                style={[
                                    styles.tabText,
                                    selected && styles.tabTextActive,
                                ]}
                            >
                                {tab.label}
                            </Text>
                        </Pressable>
                    );
                })}
            </View>

            {profileQuery.isLoading && !profile ? (
                <View style={styles.loadingCard}>
                    <ActivityIndicator color={colors.primary} />
                    <Text style={styles.loadingText}>
                        Đang tải hồ sơ cá nhân...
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

            {activeTab === "overview" ? (
                <View style={styles.sectionStack}>
                    <QrPassCard accountActive={isActive} />

                    <View style={styles.card}>
                        <View style={styles.cardHeaderRow}>
                            <Ionicons
                                name="card-outline"
                                size={20}
                                color={colors.primary}
                            />
                            <Text style={styles.cardTitle}>
                                Thẻ thư viện liên kết
                            </Text>
                        </View>

                        {!profile?.cards || profile.cards.length === 0 ? (
                            <Text style={styles.emptyText}>
                                Chưa có thẻ vật lý liên kết. Bạn có thể dùng mã
                                QR động ở trên để thay thẻ.
                            </Text>
                        ) : (
                            profile.cards.map((card) => (
                                <View key={card.id} style={styles.cardItem}>
                                    <View>
                                        <Text style={styles.cardType}>
                                            {card.card_type}
                                        </Text>
                                        <Text style={styles.cardValue}>
                                            {card.card_value}
                                        </Text>
                                    </View>
                                    <StatusBadge
                                        label={
                                            card.active
                                                ? "Đang dùng"
                                                : "Đã khóa"
                                        }
                                        tone={
                                            card.active ? "success" : "error"
                                        }
                                    />
                                </View>
                            ))
                        )}
                    </View>
                </View>
            ) : null}

            {activeTab === "consent" ? (
                <ConsentCard
                    consentVersion={consentVersion}
                    consentRequired={consentRequired}
                    isAccepting={acceptMutation.isPending}
                    isWithdrawing={withdrawMutation.isPending}
                    errorMessage={consentError}
                    onAccept={() => void handleAcceptConsent()}
                    onWithdraw={() => void handleWithdrawConsent()}
                />
            ) : null}

            {activeTab === "data" ? (
                <DataRightsSection
                    role={user?.role ?? "student"}
                    requestKind={requestKind}
                    onChangeKind={setRequestKind}
                    requestReason={requestReason}
                    onChangeReason={setRequestReason}
                />
            ) : null}

            {/* Thao tác phiên */}
            <View style={styles.footerActions}>
                {env.dataMode === "mock" ? (
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => void simulateExpiredSession()}
                        style={({ pressed }) => [
                            styles.expiredSimButton,
                            pressed && styles.disabled,
                        ]}
                    >
                        <Text style={styles.expiredSimText}>
                            Mô phỏng phiên hết hạn
                        </Text>
                    </Pressable>
                ) : null}

                <Pressable
                    accessibilityRole="button"
                    disabled={signingOut}
                    onPress={() => void handleSignOut()}
                    style={({ pressed }) => [
                        styles.logoutButton,
                        (signingOut || pressed) && styles.disabled,
                    ]}
                >
                    <Ionicons
                        name="log-out-outline"
                        size={18}
                        color={colors.surface}
                    />
                    <Text style={styles.logoutText}>
                        {signingOut ? "Đang đăng xuất..." : "Đăng xuất"}
                    </Text>
                </Pressable>
            </View>
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    content: {
        padding: spacing.md,
        gap: spacing.md,
        paddingBottom: spacing.xl,
    },
    headerCard: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.md,
        gap: spacing.sm,
    },
    headerTop: {
        flexDirection: "row",
        gap: spacing.md,
        alignItems: "center",
    },
    avatar: {
        width: 56,
        height: 56,
        borderRadius: radius.full,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },
    avatarText: {
        color: colors.primary,
        fontSize: fontSize.lg,
        fontWeight: "800",
    },
    headerInfo: {
        flex: 1,
        gap: 3,
    },
    name: {
        fontSize: fontSize.lg,
        fontWeight: "800",
        color: colors.text,
    },
    email: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    badges: {
        flexDirection: "row",
        flexWrap: "wrap",
        gap: spacing.xs,
        marginTop: spacing.xs,
    },
    permissionRow: {
        flexDirection: "row",
        gap: spacing.md,
        paddingTop: spacing.xs,
        borderTopWidth: 1,
        borderTopColor: colors.border,
    },
    permissionItem: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
    },
    permissionText: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.text,
    },
    blockBox: {
        backgroundColor: "#FEF3C7",
        borderRadius: radius.md,
        padding: spacing.sm,
        gap: 2,
    },
    blockTitle: {
        fontSize: fontSize.xs,
        fontWeight: "700",
        color: colors.warning,
    },
    blockItem: {
        fontSize: fontSize.xs,
        color: colors.warning,
        lineHeight: 18,
    },
    tabBar: {
        flexDirection: "row",
        backgroundColor: "#EAE6DC",
        borderRadius: radius.md,
        padding: 4,
        gap: 4,
    },
    tab: {
        flex: 1,
        paddingVertical: spacing.sm,
        borderRadius: radius.sm,
        alignItems: "center",
    },
    tabActive: {
        backgroundColor: colors.surface,
    },
    tabText: {
        fontSize: fontSize.xs,
        fontWeight: "600",
        color: colors.textSecondary,
    },
    tabTextActive: {
        color: colors.primary,
        fontWeight: "700",
    },
    sectionStack: {
        gap: spacing.md,
    },
    loadingCard: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        padding: spacing.md,
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        borderWidth: 1,
        borderColor: colors.border,
    },
    loadingText: {
        color: colors.textSecondary,
        fontSize: fontSize.sm,
    },
    errorCard: {
        backgroundColor: "#FEF2F2",
        borderRadius: radius.lg,
        padding: spacing.md,
        gap: spacing.sm,
        alignItems: "center",
        borderWidth: 1,
        borderColor: "#FECACA",
    },
    errorText: {
        color: colors.error,
        fontSize: fontSize.xs,
        textAlign: "center",
    },
    retryButton: {
        borderWidth: 1,
        borderColor: colors.error,
        borderRadius: radius.sm,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.xs,
    },
    retryText: {
        color: colors.error,
        fontSize: fontSize.xs,
        fontWeight: "700",
    },
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.md,
        gap: spacing.sm,
    },
    cardHeaderRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
    },
    cardTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    emptyText: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        lineHeight: 18,
    },
    cardItem: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        backgroundColor: colors.surfaceSecondary,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.sm + 2,
    },
    cardType: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        fontWeight: "600",
    },
    cardValue: {
        fontSize: fontSize.sm,
        color: colors.text,
        fontWeight: "700",
    },
    footerActions: {
        gap: spacing.sm,
        marginTop: spacing.xs,
    },
    expiredSimButton: {
        borderWidth: 1,
        borderColor: colors.accent,
        backgroundColor: "#FEF3C7",
        borderRadius: radius.md,
        paddingVertical: spacing.sm + 2,
        alignItems: "center",
    },
    expiredSimText: {
        color: colors.warning,
        fontSize: fontSize.xs,
        fontWeight: "700",
    },
    logoutButton: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: spacing.xs,
        backgroundColor: colors.primary,
        borderRadius: radius.md,
        paddingVertical: spacing.md,
    },
    logoutText: {
        color: colors.surface,
        fontSize: fontSize.md,
        fontWeight: "700",
    },
    disabled: {
        opacity: 0.6,
    },
});
