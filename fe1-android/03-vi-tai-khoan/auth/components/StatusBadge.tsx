import { StyleSheet, Text, View } from "react-native";
import { authColors, authFontSize, authRadius, authSpacing } from "../theme";

export type BadgeTone = "neutral" | "success" | "warning" | "error" | "info";

const TONE_STYLES: Record<BadgeTone, { bg: string; fg: string }> = {
    neutral: { bg: authColors.surfaceMuted, fg: authColors.textSecondary },
    success: { bg: authColors.successBg, fg: authColors.success },
    warning: { bg: authColors.warningBg, fg: authColors.warning },
    error: { bg: authColors.errorBg, fg: authColors.error },
    info: { bg: authColors.infoBg, fg: authColors.info },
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
        paddingHorizontal: authSpacing.sm + 2,
        paddingVertical: authSpacing.xs,
        borderRadius: authRadius.full,
        alignSelf: "flex-start",
    },
    text: {
        fontSize: authFontSize.xs,
        fontWeight: "600",
    },
});
