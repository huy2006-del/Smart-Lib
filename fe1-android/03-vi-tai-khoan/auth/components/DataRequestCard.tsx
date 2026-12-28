import { StyleSheet, Text, View } from "react-native";
import { authColors, authFontSize, authRadius, authSpacing } from "../theme";
import type { DataRequestItem } from "../types/auth";
import StatusBadge, { type BadgeTone } from "./StatusBadge";

const KIND_LABELS: Record<string, string> = {
    DELETE: "Yêu cầu xóa / ẩn danh hóa",
    CORRECT: "Yêu cầu chỉnh sửa thông tin",
    EXPORT: "Xuất dữ liệu cá nhân",
    WITHDRAW_CONSENT: "Rút đồng ý dữ liệu",
};

const STATUS_META: Record<string, { label: string; tone: BadgeTone }> = {
    PENDING: { label: "Đang chờ xử lý", tone: "warning" },
    DONE: { label: "Hoàn tất", tone: "success" },
    REJECTED: { label: "Từ chối", tone: "error" },
};

function formatDateTime(iso: string | null): string {
    if (!iso) return "—";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;

    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(
        date.getHours()
    )}:${pad(date.getMinutes())}`;
}

type Props = {
    item: DataRequestItem;
};

export default function DataRequestCard({ item }: Props) {
    const statusInfo = STATUS_META[item.status] ?? {
        label: item.status,
        tone: "neutral" as BadgeTone,
    };

    return (
        <View style={styles.card}>
            <View style={styles.header}>
                <Text style={styles.kind}>
                    {KIND_LABELS[item.kind] ?? item.kind}
                </Text>
                <StatusBadge label={statusInfo.label} tone={statusInfo.tone} />
            </View>

            {item.reason ? (
                <Text style={styles.reason}>Lý do gửi: {item.reason}</Text>
            ) : null}

            {item.note ? (
                <View style={styles.noteBox}>
                    <Text style={styles.noteLabel}>Phản hồi quản trị:</Text>
                    <Text style={styles.noteText}>{item.note}</Text>
                </View>
            ) : null}

            <View style={styles.footer}>
                <Text style={styles.time}>
                    Tạo: {formatDateTime(item.created_at)}
                </Text>
                {item.processed_at ? (
                    <Text style={styles.time}>
                        Xử lý: {formatDateTime(item.processed_at)}
                    </Text>
                ) : null}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        backgroundColor: authColors.surfaceMuted,
        borderRadius: authRadius.md,
        borderWidth: 1,
        borderColor: authColors.border,
        padding: authSpacing.sm + 4,
        gap: authSpacing.xs,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: authSpacing.sm,
        flexWrap: "wrap",
    },
    kind: {
        fontSize: authFontSize.sm,
        fontWeight: "700",
        color: authColors.text,
        flex: 1,
    },
    reason: {
        fontSize: authFontSize.xs,
        color: authColors.text,
        lineHeight: 18,
    },
    noteBox: {
        backgroundColor: authColors.surface,
        borderRadius: authRadius.sm,
        borderWidth: 1,
        borderColor: authColors.border,
        padding: authSpacing.xs + 2,
        gap: 2,
    },
    noteLabel: {
        fontSize: 11,
        fontWeight: "700",
        color: authColors.textSecondary,
    },
    noteText: {
        fontSize: authFontSize.xs,
        color: authColors.text,
        lineHeight: 17,
    },
    footer: {
        flexDirection: "row",
        justifyContent: "space-between",
        flexWrap: "wrap",
        gap: authSpacing.xs,
        marginTop: 2,
    },
    time: {
        fontSize: 11,
        color: authColors.textSecondary,
    },
});
