import {
    View,
    Text,
    Pressable,
    StyleSheet,
} from "react-native";

import Ionicons from "@expo/vector-icons/Ionicons";
import { colors } from "../../src/shared/theme";

type AssistantHeaderProps = {
    onNewChat: () => void;
    disabled?: boolean;
    onClose?: () => void;
    isExpanded?: boolean;
    onToggleExpand?: () => void;
};

export default function AssistantHeader({
    onNewChat,
    disabled = false,
    onClose,
    isExpanded = false,
    onToggleExpand,
}: AssistantHeaderProps) {
    return (
        <View style={styles.container}>

            <View style={styles.brand}>
                <Text style={styles.brandName}>
                    {onClose && !isExpanded ? "AI" : "Smart-Lib UTH"}
                </Text>

                <View style={styles.divider} />

                <Ionicons
                    name="sparkles-outline"
                    size={22}
                    color={colors.primary}
                />

                <Text
                    style={styles.title}
                    numberOfLines={1}
                >
                    Trợ lý AI
                </Text>
            </View>

            <View style={styles.actions}>
                <Pressable
                    onPress={onNewChat}
                    disabled={disabled}
                    accessibilityRole="button"
                    accessibilityLabel="Tạo cuộc trò chuyện mới"
                    style={({ pressed }) => [
                        styles.iconButton,
                        pressed && styles.pressed,
                        disabled && styles.disabled,
                    ]}
                >
                    <Ionicons
                        name="create-outline"
                        size={24}
                        color={colors.primary}
                    />
                </Pressable>

                {onToggleExpand && (
                    <Pressable
                        onPress={onToggleExpand}
                        accessibilityRole="button"
                        accessibilityLabel={
                            isExpanded
                                ? "Thu nhỏ khung chat"
                                : "Mở rộng khung chat"
                        }
                        style={({ pressed }) => [
                            styles.iconButton,
                            pressed && styles.pressed,
                        ]}
                    >
                        <Ionicons
                            name={
                                isExpanded
                                    ? "contract-outline"
                                    : "expand-outline"
                            }
                            size={22}
                            color={colors.primary}
                        />
                    </Pressable>
                )}

                {onClose && (
                    <Pressable
                        onPress={onClose}
                        accessibilityRole="button"
                        accessibilityLabel="Đóng trợ lý AI"
                        style={({ pressed }) => [
                            styles.iconButton,
                            pressed && styles.pressed,
                        ]}
                    >
                        <Ionicons
                            name="close-outline"
                            size={26}
                            color={colors.primary}
                        />
                    </Pressable>
                )}
            </View>

        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: colors.background,
        gap: 8,
    },

    brand: {
        flexDirection: "row",
        alignItems: "center",
        flexShrink: 1,
        gap: 8,
    },

    actions: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
    },

    brandName: {
        color: colors.primary,
        fontSize: 16,
        fontWeight: "800",
        letterSpacing: -0.4,
    },

    divider: {
        width: 1,
        height: 24,
        backgroundColor: colors.border,
    },

    title: {
        fontSize: 17,
        fontWeight: "700",
        color: colors.text,
        flexShrink: 1,
    },

    iconButton: {
        width: 38,
        height: 38,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
    },

    pressed: {
        backgroundColor: colors.primaryLight,
    },

    disabled: {
        opacity: 0.4,
    },
});