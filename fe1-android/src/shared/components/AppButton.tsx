import {
    Pressable,
    Text,
    StyleSheet,
    ActivityIndicator,
} from "react-native";

import { colors, spacing, radius, fontSize } from "../theme";

type Props = {
    title: string;
    onPress: () => void;
    loading?: boolean;
    disabled?: boolean;
};

export default function AppButton({
    title,
    onPress,
    loading = false,
    disabled = false,
}: Props) {
    return (
        <Pressable
            accessibilityRole="button"
            onPress={onPress}
            disabled={disabled || loading}
            style={({ pressed }) => [
                styles.button,
                (disabled || loading || pressed) && styles.inactive,
            ]}
        >
            {loading ? (
                <ActivityIndicator color={colors.surface} />
            ) : (
                <Text style={styles.text}>{title}</Text>
            )}
        </Pressable>
    );
}

const styles = StyleSheet.create({
    button: {
        backgroundColor: colors.primary,
        paddingVertical: spacing.md,
        paddingHorizontal: spacing.lg,
        borderRadius: radius.md,
        alignItems: "center",
    },
    text: {
        color: colors.surface,
        fontSize: fontSize.lg,
        fontWeight: "600",
    },
    inactive: {
        opacity: 0.6,
    },
});