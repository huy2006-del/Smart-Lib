import { useState } from "react";
import {
    ActivityIndicator,
    Platform,
    Pressable,
    Share,
    StyleSheet,
    Text,
    TextInput,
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
import DataRequestCard from "../components/DataRequestCard";
import {
    useCreateDataRequest,
    useExportPersonalData,
    useMyDataRequests,
} from "../hooks/useAuthQueries";
import { getAuthErrorMessage } from "../services/auth.service";
import type {
    AuthRole,
    DataExportResponse,
    DataRequestKind,
} from "../types/auth";

type Props = {
    role: AuthRole;
    requestKind: DataRequestKind;
    onChangeKind: (kind: DataRequestKind) => void;
    requestReason: string;
    onChangeReason: (value: string) => void;
};

export default function DataRightsSection({
    role,
    requestKind,
    onChangeKind,
    requestReason,
    onChangeReason,
}: Props) {
    const requestsQuery = useMyDataRequests(true);
    const createRequestMutation = useCreateDataRequest();
    const exportMutation = useExportPersonalData(role);

    const [exportJson, setExportJson] = useState<DataExportResponse | null>(
        null
    );
    const [exportError, setExportError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

    async function handleExport() {
        if (exportMutation.isPending) return;
        setExportError(null);

        try {
            const data = await exportMutation.mutateAsync();
            setExportJson(data);
        } catch (error) {
            setExportError(getAuthErrorMessage(error));
        }
    }

    async function handleShareJson() {
        if (!exportJson) return;
        const jsonString = JSON.stringify(exportJson, null, 2);

        try {
            if (Platform.OS === "web" && typeof document !== "undefined") {
                const blob = new Blob([jsonString], {
                    type: "application/json;charset=utf-8",
                });
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement("a");
                anchor.href = url;
                anchor.download = "smart-lib-personal-data.json";
                document.body.appendChild(anchor);
                anchor.click();
                document.body.removeChild(anchor);
                URL.revokeObjectURL(url);
                return;
            }

            await Share.share({
                title: "smart-lib-personal-data.json",
                message: jsonString,
            });
        } catch {
            setExportError("Không mở được hộp thoại chia sẻ / tải file JSON.");
        }
    }

    async function handleSubmitRequest() {
        if (createRequestMutation.isPending) return;
        setSubmitError(null);
        setSubmitSuccess(null);

        try {
            await createRequestMutation.mutateAsync({
                kind: requestKind,
                reason: requestReason.trim() || undefined,
            });
            onChangeReason("");
            setSubmitSuccess(
                requestKind === "DELETE"
                    ? "Đã gửi yêu cầu xóa dữ liệu. Quản trị viên sẽ xem xét và xử lý."
                    : "Đã gửi yêu cầu chỉnh sửa dữ liệu. Quản trị viên sẽ xem xét và xử lý."
            );
        } catch (error) {
            setSubmitError(getAuthErrorMessage(error));
        }
    }

    const formattedJson = exportJson
        ? JSON.stringify(exportJson, null, 2)
        : null;

    return (
        <View style={styles.container}>
            {/* UC-22: Xem & tải dữ liệu cá nhân dạng JSON */}
            <View style={styles.card}>
                <View style={styles.headerRow}>
                    <Ionicons
                        name="download-outline"
                        size={20}
                        color={colors.primary}
                    />
                    <Text style={styles.cardTitle}>
                        Xuất dữ liệu cá nhân (UC-22)
                    </Text>
                </View>

                <Text style={styles.hint}>
                    Xem và tải bản sao JSON toàn bộ dữ liệu cá nhân hệ thống đang
                    lưu (không gồm nội dung file in).
                </Text>

                {exportError ? (
                    <Text style={styles.errorText}>{exportError}</Text>
                ) : null}

                <View style={styles.buttonRow}>
                    <Pressable
                        accessibilityRole="button"
                        disabled={exportMutation.isPending}
                        onPress={() => void handleExport()}
                        style={({ pressed }) => [
                            styles.primaryButton,
                            (exportMutation.isPending || pressed) &&
                                styles.disabled,
                        ]}
                    >
                        {exportMutation.isPending ? (
                            <ActivityIndicator color={colors.surface} />
                        ) : (
                            <Text style={styles.primaryButtonText}>
                                {exportJson
                                    ? "Tải lại JSON"
                                    : "Xem dữ liệu JSON"}
                            </Text>
                        )}
                    </Pressable>

                    {exportJson ? (
                        <Pressable
                            accessibilityRole="button"
                            onPress={() => void handleShareJson()}
                            style={({ pressed }) => [
                                styles.secondaryButton,
                                pressed && styles.disabled,
                            ]}
                        >
                            <Ionicons
                                name="share-outline"
                                size={16}
                                color={colors.primary}
                            />
                            <Text style={styles.secondaryButtonText}>
                                Chia sẻ / Tải
                            </Text>
                        </Pressable>
                    ) : null}
                </View>

                {formattedJson ? (
                    <View style={styles.jsonBox}>
                        <Text selectable style={styles.jsonText}>
                            {formattedJson.length > 2200
                                ? `${formattedJson.slice(0, 2200)}\n... (nhấn "Chia sẻ / Tải" để xem đầy đủ)`
                                : formattedJson}
                        </Text>
                    </View>
                ) : null}
            </View>

            {/* UC-24: Gửi yêu cầu CORRECT / DELETE */}
            <View style={styles.card}>
                <View style={styles.headerRow}>
                    <Ionicons
                        name="document-text-outline"
                        size={20}
                        color={colors.primary}
                    />
                    <Text style={styles.cardTitle}>
                        Yêu cầu chỉnh sửa / xóa dữ liệu (UC-24)
                    </Text>
                </View>

                <Text style={styles.hint}>
                    Chỉ quản trị viên mới có quyền duyệt yêu cầu. Ứng dụng không
                    tự xóa tài khoản hoặc dữ liệu giao dịch.
                </Text>

                <View style={styles.segmentRow}>
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => onChangeKind("DELETE")}
                        style={[
                            styles.segment,
                            requestKind === "DELETE" && styles.segmentActive,
                        ]}
                    >
                        <Text
                            style={[
                                styles.segmentText,
                                requestKind === "DELETE" &&
                                    styles.segmentTextActive,
                            ]}
                        >
                            Xóa dữ liệu
                        </Text>
                    </Pressable>

                    <Pressable
                        accessibilityRole="button"
                        onPress={() => onChangeKind("CORRECT")}
                        style={[
                            styles.segment,
                            requestKind === "CORRECT" && styles.segmentActive,
                        ]}
                    >
                        <Text
                            style={[
                                styles.segmentText,
                                requestKind === "CORRECT" &&
                                    styles.segmentTextActive,
                            ]}
                        >
                            Chỉnh sửa
                        </Text>
                    </Pressable>
                </View>

                {env.dataMode === "api" && requestKind === "CORRECT" ? (
                    <Text style={styles.warningNote}>
                        Lưu ý: BE1 hiện mới mở loại DELETE trên POST
                        /me/data-requests; loại CORRECT đang chờ chốt với BE1.
                    </Text>
                ) : null}

                <TextInput
                    value={requestReason}
                    onChangeText={onChangeReason}
                    placeholder="Nhập lý do gửi yêu cầu (tùy chọn)..."
                    placeholderTextColor={colors.textSecondary}
                    multiline
                    numberOfLines={3}
                    maxLength={1000}
                    style={styles.input}
                />

                {submitError ? (
                    <Text style={styles.errorText}>{submitError}</Text>
                ) : null}

                {submitSuccess ? (
                    <Text style={styles.successText}>{submitSuccess}</Text>
                ) : null}

                <Pressable
                    accessibilityRole="button"
                    disabled={createRequestMutation.isPending}
                    onPress={() => void handleSubmitRequest()}
                    style={({ pressed }) => [
                        styles.primaryButton,
                        (createRequestMutation.isPending || pressed) &&
                            styles.disabled,
                    ]}
                >
                    {createRequestMutation.isPending ? (
                        <ActivityIndicator color={colors.surface} />
                    ) : (
                        <Text style={styles.primaryButtonText}>
                            {requestKind === "DELETE"
                                ? "Gửi yêu cầu xóa dữ liệu"
                                : "Gửi yêu cầu chỉnh sửa"}
                        </Text>
                    )}
                </Pressable>
            </View>

            {/* Danh sách yêu cầu đã gửi */}
            <View style={styles.card}>
                <View style={styles.listHeader}>
                    <Text style={styles.cardTitle}>Lịch sử yêu cầu</Text>
                    <Pressable
                        accessibilityRole="button"
                        onPress={() => void requestsQuery.refetch()}
                        disabled={requestsQuery.isFetching}
                    >
                        <Text style={styles.refreshLink}>
                            {requestsQuery.isFetching
                                ? "Đang tải..."
                                : "Làm mới"}
                        </Text>
                    </Pressable>
                </View>

                {requestsQuery.isLoading ? (
                    <ActivityIndicator color={colors.primary} />
                ) : requestsQuery.isError ? (
                    <View style={styles.stateBox}>
                        <Text style={styles.errorText}>
                            {getAuthErrorMessage(requestsQuery.error)}
                        </Text>
                        <Pressable
                            accessibilityRole="button"
                            onPress={() => void requestsQuery.refetch()}
                            style={styles.retryButton}
                        >
                            <Text style={styles.retryText}>Thử lại</Text>
                        </Pressable>
                    </View>
                ) : !requestsQuery.data || requestsQuery.data.length === 0 ? (
                    <Text style={styles.emptyText}>
                        Bạn chưa có yêu cầu dữ liệu nào.
                    </Text>
                ) : (
                    <View style={styles.list}>
                        {requestsQuery.data.map((item) => (
                            <DataRequestCard key={item.id} item={item} />
                        ))}
                    </View>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        gap: spacing.md,
    },
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        padding: spacing.md,
        gap: spacing.sm,
    },
    headerRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
    },
    listHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    cardTitle: {
        fontSize: fontSize.md,
        fontWeight: "700",
        color: colors.text,
    },
    hint: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
        lineHeight: 18,
    },
    buttonRow: {
        flexDirection: "row",
        gap: spacing.sm,
    },
    primaryButton: {
        flex: 1,
        backgroundColor: colors.primary,
        paddingVertical: spacing.sm + 2,
        paddingHorizontal: spacing.md,
        borderRadius: radius.md,
        alignItems: "center",
        justifyContent: "center",
    },
    primaryButtonText: {
        color: colors.surface,
        fontSize: fontSize.sm,
        fontWeight: "700",
    },
    secondaryButton: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.xs,
        borderWidth: 1,
        borderColor: colors.primary,
        borderRadius: radius.md,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm + 2,
    },
    secondaryButtonText: {
        color: colors.primary,
        fontSize: fontSize.sm,
        fontWeight: "700",
    },
    jsonBox: {
        backgroundColor: "#0F172A",
        borderRadius: radius.md,
        padding: spacing.sm,
    },
    jsonText: {
        color: "#E2E8F0",
        fontSize: 11,
        lineHeight: 16,
        fontFamily: "monospace",
    },
    segmentRow: {
        flexDirection: "row",
        gap: spacing.xs,
    },
    segment: {
        flex: 1,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surfaceSecondary,
        borderRadius: radius.md,
        paddingVertical: spacing.sm,
        alignItems: "center",
    },
    segmentActive: {
        borderColor: colors.primary,
        backgroundColor: colors.primaryLight,
    },
    segmentText: {
        fontSize: fontSize.sm,
        fontWeight: "600",
        color: colors.textSecondary,
    },
    segmentTextActive: {
        color: colors.primary,
        fontWeight: "700",
    },
    warningNote: {
        fontSize: fontSize.xs,
        color: colors.warning,
        backgroundColor: "#FEF3C7",
        borderRadius: radius.sm,
        padding: spacing.xs + 2,
        lineHeight: 17,
    },
    input: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        backgroundColor: colors.surfaceSecondary,
        padding: spacing.sm,
        minHeight: 78,
        textAlignVertical: "top",
        fontSize: fontSize.sm,
        color: colors.text,
    },
    errorText: {
        fontSize: fontSize.xs,
        color: colors.error,
        lineHeight: 18,
    },
    successText: {
        fontSize: fontSize.xs,
        color: colors.success,
        lineHeight: 18,
        fontWeight: "600",
    },
    refreshLink: {
        color: colors.info,
        fontSize: fontSize.xs,
        fontWeight: "700",
    },
    stateBox: {
        alignItems: "center",
        gap: spacing.xs,
        paddingVertical: spacing.sm,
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
        fontWeight: "600",
    },
    emptyText: {
        fontSize: fontSize.sm,
        color: colors.textSecondary,
        textAlign: "center",
        paddingVertical: spacing.sm,
    },
    list: {
        gap: spacing.sm,
    },
    disabled: {
        opacity: 0.6,
    },
});
