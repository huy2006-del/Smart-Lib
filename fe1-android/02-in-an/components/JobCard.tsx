import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import { formatMoney } from "../services/printing.service";
import type { PrintJob } from "../types/printing";
import StatusTag from "./StatusTag";

type Props = {
    job: PrintJob;
    onPress: () => void;
};

export default function JobCard({ job, onPress }: Props) {
    const colorText = job.color === "COLOR" ? "Màu" : "Đen trắng";
    const duplexText = job.duplex ? "2 mặt" : "1 mặt";

    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [styles.card, pressed && { opacity: 0.75 }]}
        >
            <View style={styles.topRow}>
                <Text style={styles.code}>#{job.code}</Text>
                <StatusTag status={job.status} />
            </View>

            <Text style={styles.fileName} numberOfLines={1}>
                {job.original_name ?? "Tài liệu in"}
            </Text>

            <Text style={styles.meta}>
                {job.sheets_planned} tờ · {job.paper_size} · {colorText} ·{" "}
                {duplexText} · {job.copies} bản
            </Text>

            <View style={styles.bottomRow}>
                <Text style={styles.price}>
                    {job.amount_held === 0
                        ? "Miễn phí (0đ)"
                        : formatMoney(job.amount_held)}
                </Text>
                {job.free_sheets_held > 0 && (
                    <Text style={styles.freeNote}>
                        Dùng {job.free_sheets_held} tờ miễn phí
                    </Text>
                )}
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: radius.md,
        padding: spacing.md,
        gap: 6,
    },
    topRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
    },
    code: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.primary,
    },
    fileName: {
        fontSize: fontSize.md,
        fontWeight: "600",
        color: colors.text,
    },
    meta: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    bottomRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginTop: 2,
    },
    price: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
    },
    freeNote: {
        fontSize: fontSize.xs,
        color: colors.accent,
        fontWeight: "600",
    },
});
