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
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import DataRequestCard from "../components/DataRequestCard";
import {
    useCreateDataRequest,
    useExportPersonalData,
    useMyDataRequests,
} from "../hooks/useAuthQueries";
import { getAuthErrorMessage } from "../services/auth.service";
import { authColors, authFontSize, authRadius, authSpacing } from "../theme";
import type { AuthRole, DataExportResponse } from "../types/auth";

const EXPORT_FILENAME = "smart-lib-personal-data.json";

type Props = {
    userId?: string | null;
    role: AuthRole;
    deleteReason: string;
    onChangeReason: (value: string) => void;
};

export default function DataRightsSection({
    userId,
    role,
    deleteReason,
    onChangeReason,
}: Props) {
    const requestsQuery = useMyDataRequests(userId, true);
    const createRequestMutation = useCreateDataRequest(userId);
    const exportMutation = useExportPersonalData(userId, role);

    const [exportJson, setExportJson] = useState<DataExportResponse | null>(
        null
    );
    const [exportError, setExportError] = useState<string | null>(null);
    const [exportSuccess, setExportSuccess] = useState<string | null>(null);
    const [isSavingFile, setIsSavingFile] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

    async function handleExport() {
        if (exportMutation.isPending) return;
        setExportError(null);
        setExportSuccess(null);

        try {
            const data = await exportMutation.mutateAsync();
            setExportJson(data);
        } catch (error) {
            setExportError(getAuthErrorMessage(error));
        }
    }

    async function handleDownloadJson() {
        if (!exportJson || isSavingFile) return;
        setExportError(null);
        setExportSuccess(null);
        setIsSavingFile(true);

        const jsonString = JSON.stringify(exportJson, null, 2);

        try {
            if (Platform.OS === "web" && typeof document !== "undefined") {
                const blob = new Blob([jsonString], {
                    type: "application/json;charset=utf-8",
                });
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement("a");
                anchor.href = url;
                anchor.download = EXPORT_FILENAME;
                document.body.appendChild(anchor);
                anchor.click();
                document.body.removeChild(anchor);
                URL.revokeObjectURL(url);
                setExportSuccess(`Đã tải xuống file ${EXPORT_FILENAME}.`);
                return;
            }

            // Android / iOS: ghi file JSON thật vào bộ nhớ đệm rồi mở hộp thoại lưu / chia sẻ file.
            const file = new File(Paths.cache, EXPORT_FILENAME);
            file.create({ overwrite: true });
            await file.write(jsonString);

            const canShareFile = await Sharing.isAvailableAsync();
            if (canShareFile) {
                await Sharing.shareAsync(file.uri, {
                    mimeType: "application/json",
                    dialogTitle: "Tải xuống dữ liệu cá nhân (JSON)",
                    UTI: "public.json",
                });
                setExportSuccess(`Đã xuất file ${EXPORT_FILENAME}.`);
                return;
            }

            await Share.share({
                title: EXPORT_FILENAME,
                message: jsonString,
            });
            setExportSuccess("Đã mở hộp thoại chia sẻ dữ liệu JSON.");
        } catch (error) {
            setExportError(
                error instanceof Error && error.message
                    ? `Không thể xuất file JSON: ${error.message}`
                    : "Không thể lưu hoặc chia sẻ file JSON."
            );
        } finally {
            setIsSavingFile(false);
        }
    }

    async function handleSubmitDeleteRequest() {
        if (createRequestMutation.isPending) return;
        setSubmitError(null);
        setSubmitSuccess(null);

        try {
            await createRequestMutation.mutateAsync({
                kind: "DELETE",
                reason: deleteReason.trim() || undefined,
            });
            onChangeReason("");
            setSubmitSuccess(
                "Đã gửi yêu cầu xóa dữ liệu. Quản trị viên sẽ xem xét và phản hồi."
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
            {/* UC-22: Xem & xuất dữ liệu cá nhân dạng file JSON (Web + Android/iOS) */}
            <View style={styles.card}>
                <View style={styles.headerRow}>
                    <Ionicons
                        name="download-outline"
                        size={20}
                        color={authColors.primary}
                    />
                    <Text style={styles.cardTitle}>
                        Xem & xuất dữ liệu (UC-22)
                    </Text>
                </View>

                <Text style={styles.hint}>
                    Xem trước và tải xuống file{" "}
                    <Text style={styles.monoInline}>{EXPORT_FILENAME}</Text>{" "}
                    chứa dữ liệu cá nhân hệ thống đang lưu (không bao gồm nội
                    dung file in).
                </Text>

                {exportError ? (
                    <Text style={styles.errorText}>{exportError}</Text>
                ) : null}

                {exportSuccess ? (
                    <Text style={styles.successText}>{exportSuccess}</Text>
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
                            <ActivityIndicator color={authColors.surface} />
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
                            disabled={isSavingFile}
                            onPress={() => void handleDownloadJson()}
                            style={({ pressed }) => [
                                styles.secondaryButton,
                                (isSavingFile || pressed) && styles.disabled,
                            ]}
                        >
                            {isSavingFile ? (
                                <ActivityIndicator
                                    size="small"
                                    color={authColors.primary}
                                />
                            ) : (
                                <>
                                    <Ionicons
                                        name="download-outline"
                                        size={16}
                                        color={authColors.primary}
                                    />
                                    <Text style={styles.secondaryButtonText}>
                                        Tải file .json
                                    </Text>
                                </>
                            )}
                        </Pressable>
                    ) : null}
                </View>

                {formattedJson ? (
                    <View style={styles.jsonBox}>
                        <Text selectable style={styles.jsonText}>
                            {formattedJson.length > 2400
                                ? `${formattedJson.slice(0, 2400)}\n... (nhấn "Tải file .json" để xem đầy đủ)`
                                : formattedJson}
                        </Text>
                    </View>
                ) : null}
            </View>

            {/* UC-24: Yêu cầu xóa dữ liệu (chỉ DELETE theo BE1 hiện tại) */}
            <View style={styles.card}>
                <View style={styles.headerRow}>
                    <Ionicons
                        name="trash-outline"
                        size={20}
                        color={authColors.error}
                    />
                    <Text style={styles.cardTitle}>
                        Yêu cầu xóa dữ liệu (UC-24)
                    </Text>
                </View>

                <Text style={styles.hint}>
                    Chỉ quản trị viên mới có quyền duyệt yêu cầu ẩn danh hóa /
                    xóa khi bạn không còn sách đang mượn, phạt chưa trả hoặc
                    lệnh in chờ xử lý. Yêu cầu chỉnh sửa dữ liệu chưa được triển
                    khai do BE1 chưa hỗ trợ.
                </Text>

                <TextInput
                    value={deleteReason}
                    onChangeText={onChangeReason}
                    placeholder="Nhập lý do yêu cầu xóa dữ liệu (tùy chọn)..."
                    placeholderTextColor={authColors.textSecondary}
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
                    onPress={() => void handleSubmitDeleteRequest()}
                    style={({ pressed }) => [
                        styles.dangerButton,
                        (createRequestMutation.isPending || pressed) &&
                            styles.disabled,
                    ]}
                >
                    {createRequestMutation.isPending ? (
                        <ActivityIndicator color={authColors.surface} />
                    ) : (
                        <Text style={styles.primaryButtonText}>
                            Gửi yêu cầu xóa dữ liệu
                        </Text>
                    )}
                </Pressable>
            </View>

            {/* Lịch sử yêu cầu */}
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
                    <ActivityIndicator color={authColors.primary} />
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
        gap: authSpacing.md,
    },
    card: {
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        padding: authSpacing.md,
        gap: authSpacing.sm + 2,
    },
    headerRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.xs,
    },
    listHeader: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
    },
    cardTitle: {
        fontSize: authFontSize.md,
        fontWeight: "700",
        color: authColors.text,
    },
    hint: {
        fontSize: authFontSize.xs,
        color: authColors.textSecondary,
        lineHeight: 18,
    },
    monoInline: {
        fontFamily: "monospace",
        color: authColors.text,
    },
    buttonRow: {
        flexDirection: "row",
        gap: authSpacing.sm,
    },
    primaryButton: {
        flex: 1,
        backgroundColor: authColors.primary,
        paddingVertical: authSpacing.sm + 4,
        paddingHorizontal: authSpacing.md,
        borderRadius: authRadius.full,
        alignItems: "center",
        justifyContent: "center",
    },
    dangerButton: {
        backgroundColor: authColors.error,
        paddingVertical: authSpacing.sm + 4,
        paddingHorizontal: authSpacing.md,
        borderRadius: authRadius.full,
        alignItems: "center",
        justifyContent: "center",
    },
    primaryButtonText: {
        color: authColors.surface,
        fontSize: authFontSize.sm,
        fontWeight: "700",
    },
    secondaryButton: {
        flexDirection: "row",
        alignItems: "center",
        gap: authSpacing.xs,
        borderWidth: 1,
        borderColor: authColors.primary,
        borderRadius: authRadius.full,
        paddingHorizontal: authSpacing.md,
        paddingVertical: authSpacing.sm + 2,
    },
    secondaryButtonText: {
        color: authColors.primary,
        fontSize: authFontSize.sm,
        fontWeight: "700",
    },
    jsonBox: {
        backgroundColor: "#142322",
        borderRadius: authRadius.md,
        padding: authSpacing.sm + 2,
    },
    jsonText: {
        color: "#E8F1EF",
        fontSize: 11,
        lineHeight: 16,
        fontFamily: "monospace",
    },
    input: {
        borderWidth: 1,
        borderColor: authColors.border,
        borderRadius: authRadius.md,
        backgroundColor: authColors.surfaceMuted,
        padding: authSpacing.sm + 2,
        minHeight: 80,
        textAlignVertical: "top",
        fontSize: authFontSize.sm,
        color: authColors.text,
    },
    errorText: {
        fontSize: authFontSize.xs,
        color: authColors.error,
        lineHeight: 18,
    },
    successText: {
        fontSize: authFontSize.xs,
        color: authColors.primary,
        lineHeight: 18,
        fontWeight: "600",
    },
    refreshLink: {
        color: authColors.primary,
        fontSize: authFontSize.xs,
        fontWeight: "700",
    },
    stateBox: {
        alignItems: "center",
        gap: authSpacing.xs,
        paddingVertical: authSpacing.sm,
    },
    retryButton: {
        borderWidth: 1,
        borderColor: authColors.error,
        borderRadius: authRadius.full,
        paddingHorizontal: authSpacing.md,
        paddingVertical: authSpacing.xs,
    },
    retryText: {
        color: authColors.error,
        fontSize: authFontSize.xs,
        fontWeight: "600",
    },
    emptyText: {
        fontSize: authFontSize.sm,
        color: authColors.textSecondary,
        textAlign: "center",
        paddingVertical: authSpacing.sm,
    },
    list: {
        gap: authSpacing.sm,
    },
    disabled: {
        opacity: 0.6,
    },
});
