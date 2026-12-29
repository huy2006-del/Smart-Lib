import { Pressable, StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, fontSize, radius } from "../../src/shared/theme";
import { formatMoney } from "../services/printing.service";
import type { PrintJob } from "../types/printing";
import StatusTag from "./StatusTag";

type Props = {
    job: PrintJob;
    onPress: () => void;
    isLast?: boolean;
};

export function FileDocBadge({ fileName }: { fileName: string | null }) {
    const lower = (fileName ?? "").toLowerCase();
    let ext = "PDF";
    let badgeColor = colors.error;
    if (lower.endsWith(".doc") || lower.endsWith(".docx")) {
        ext = "DOC";
        badgeColor = colors.info;
    } else if (
        lower.endsWith(".jpg") ||
        lower.endsWith(".jpeg") ||
        lower.endsWith(".png")
    ) {
        ext = "IMG";
        badgeColor = colors.success;
    }

    return (
        <View style={styles.docWrap}>
            <View style={styles.docBody}>
                <View style={styles.docFold} />
                <View style={styles.docLine1} />
                <View style={styles.docLine2} />
            </View>
            <View style={[styles.docRibbon, { backgroundColor: badgeColor }]}>
                <Text style={styles.docRibbonText}>{ext}</Text>
            </View>
        </View>
    );
}

export default function JobCard({ job, onPress, isLast = false }: Props) {
    const metaParts: string[] = [
        `${job.sheets_planned} tờ`,
        job.color === "COLOR" ? "In màu" : job.paper_size,
        job.amount_held === 0 ? "Miễn phí" : formatMoney(job.amount_held),
    ];

    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [
                styles.row,
                !isLast && styles.divider,
                pressed && styles.pressed,
            ]}
        >
            <FileDocBadge fileName={job.original_name} />

            <View style={styles.infoCol}>
                <Text style={styles.fileName} numberOfLines={1}>
                    {job.original_name ?? `Lệnh #${job.code}`}
                </Text>
                <Text style={styles.meta} numberOfLines={1}>
                    {metaParts.join(" · ")}
                </Text>
            </View>

            <View style={styles.rightWrap}>
                <StatusTag status={job.status} />
                <Ionicons
                    name="chevron-forward"
                    size={16}
                    color={colors.textSecondary}
                />
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    row: {
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 14,
        gap: 12,
    },
    divider: {
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },
    pressed: {
        opacity: 0.72,
    },
    docWrap: {
        width: 38,
        height: 42,
        position: "relative",
        alignItems: "center",
        justifyContent: "flex-start",
    },
    docBody: {
        width: 30,
        height: 36,
        borderRadius: 5,
        borderWidth: 1.5,
        borderColor: colors.textSecondary,
        backgroundColor: colors.surface,
        paddingTop: 10,
        paddingHorizontal: 5,
        gap: 3,
        overflow: "hidden",
    },
    docFold: {
        position: "absolute",
        top: 0,
        right: 0,
        width: 9,
        height: 9,
        backgroundColor: colors.border,
        borderBottomLeftRadius: 3,
    },
    docLine1: {
        height: 2,
        width: "75%",
        backgroundColor: colors.border,
        borderRadius: 1,
    },
    docLine2: {
        height: 2,
        width: "55%",
        backgroundColor: colors.border,
        borderRadius: 1,
    },
    docRibbon: {
        position: "absolute",
        bottom: 3,
        left: 1,
        right: 1,
        paddingVertical: 2,
        borderRadius: radius.sm - 4,
        alignItems: "center",
    },
    docRibbonText: {
        fontSize: 9,
        fontWeight: "800",
        color: colors.surface,
        letterSpacing: 0.4,
    },
    infoCol: {
        flex: 1,
        gap: 3,
    },
    fileName: {
        fontSize: fontSize.sm,
        fontWeight: "700",
        color: colors.text,
    },
    meta: {
        fontSize: fontSize.xs,
        color: colors.textSecondary,
    },
    rightWrap: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
    },
});
