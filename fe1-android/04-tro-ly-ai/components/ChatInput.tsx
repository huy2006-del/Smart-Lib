import {
    View,
    Text,
    TextInput,
    Pressable,
    StyleSheet,
} from "react-native";

import Ionicons from "@expo/vector-icons/Ionicons";
import { colors } from "../../src/shared/theme";

type ChatInputProps = {
    value: string;
    onChangeText: (text: string) => void;
    onSend: () => void;
    disabled?: boolean;
};

export default function ChatInput({
    value,
    onChangeText,
    onSend,
    disabled = false,
}: ChatInputProps) {

    const canSend =
        value.trim().length > 0 && !disabled;

    return (
        <View style={styles.container}>

            <Text style={styles.disclaimer}>
                AI có thể trả lời chưa chính xác.
            </Text>

            <View style={styles.inputContainer}>

                <TextInput
                    style={styles.input}
                    value={value}
                    onChangeText={onChangeText}
                    placeholder="Nhập câu hỏi của bạn..."
                    placeholderTextColor={colors.textSecondary}
                    multiline
                />

                <Pressable
                    onPress={onSend}
                    disabled={!canSend}
                    accessibilityRole="button"
                    accessibilityLabel="Gửi tin nhắn"
                    style={[
                        styles.sendButton,
                        !canSend && styles.disabledButton,
                    ]}
                >
                    <Ionicons
                        name="send"
                        size={20}
                        color="#FFFFFF"
                    />
                </Pressable>

            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: 12,
        gap: 8,
        backgroundColor: colors.background,
    },

    disclaimer: {
        fontSize: 12,
        color: colors.textSecondary,
        textAlign: "center",
    },

    inputContainer: {
        flexDirection: "row",
        alignItems: "flex-end",
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 28,
        paddingHorizontal: 12,
        paddingVertical: 6,
        gap: 8,
    },

    input: {
        flex: 1,
        minHeight: 42,
        maxHeight: 120,
        paddingVertical: 10,
        fontSize: 16,
        color: colors.text,
    },

    sendButton: {
        width: 42,
        height: 42,
        borderRadius: 21,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
    },

    disabledButton: {
        opacity: 0.4,
    },
});