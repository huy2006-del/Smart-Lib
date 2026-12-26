import { StyleSheet, Text, View } from "react-native";
import { colors, fontSize, radius, spacing } from "../../../src/shared/theme";

export type BadgeTone = "neutral" | "success" | "warning" | "error" | "info";

const TONE_STYLES: Record<BadgeTone, { bg: string; fg: string }> = {
    neutral: { bg: "#ECEAE4", fg: colors.textSecondary },
    success: { bg: "#DCFCE7", fg: colors.success },
    warning: { bg: "#FEF3C7", fg: colors.warning },
    error: { bg: "#FEE2E2", fg: colors.error },
    info: { bg: colors.primaryLight, fg: colors.info },
};

type Props = {
    label: string;
    tone?: BadgeTone;
};

export default function StatusBadge({ label, tone = "neutral" }: Props) {
    const palette = TONE_STYLES[tone];

    return (
        <View style={[styles.badge, { backgroundColor: palette.bg }]}>
            <Text style={[styles.text, { color: palette.fg }]}>{label}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    badge: {
        paddingHorizontal: spacing.sm,
        paddingVertical: spacing.xs,
        borderRadius: radius.full,
        alignSelf: "flex-start",
    },
    text: {
        fontSize: fontSize.xs,
        fontWeight: "600",
    },
});
