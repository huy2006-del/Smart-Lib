import {
    View,
    Text,
    Pressable,
    StyleSheet,
} from "react-native";

import Ionicons from "@expo/vector-icons/Ionicons";

import type {
    ChatMessage,
    AssistantFeedback,
} from "../types/assistant";

import BookRecommendation from "./BookRecommendation";
import { colors } from "../../src/shared/theme";

export default function ChatBubble({
    message,
    onBookPress,
    onFeedback,
}: {
    message: ChatMessage;

    onBookPress?: (bookId: string) => void;

    onFeedback?: (
        messageId: string,
        feedback: AssistantFeedback
    ) => void;
}) {
    const isUser = message.role === "user";

    return (
        <View
            style={[
                styles.container,
                isUser
                    ? styles.userContainer
                    : styles.aiContainer,
            ]}
        >
            {/* Tiêu đề AI */}
            {!isUser && (
                <View style={styles.aiHeader}>
                    <View style={styles.aiAvatar}>
                        <Ionicons
                            name="sparkles-outline"
                            size={22}
                            color={colors.primary}
                        />
                    </View>

                    <Text style={styles.aiName}>
                        Smart-Lib AI
                    </Text>
                </View>
            )}

            {/* Nội dung tin nhắn */}
            <Text
                selectable
                style={[
                    styles.message,
                    isUser && styles.userMessage,
                ]}
            >
                {message.content}
            </Text>

            {/* Sách đề xuất */}
            {!isUser &&
                onBookPress &&
                message.recommendedBooks?.map((book) => (
                    <BookRecommendation
                        key={book.id}
                        book={book}
                        onPress={onBookPress}
                    />
                ))
            }

            {/* Đánh giá câu trả lời */}
            {!isUser && onFeedback && (
                <View style={styles.feedbackRow}>

                    <Pressable
                        onPress={() =>
                            onFeedback(message.id, "helpful")
                        }
                        accessibilityRole="button"
                        accessibilityLabel="Hữu ích"
                        hitSlop={8}
                    >
                        <Ionicons
                            name={
                                message.feedback === "helpful"
                                    ? "thumbs-up"
                                    : "thumbs-up-outline"
                            }
                            size={21}
                            color={
                                message.feedback === "helpful"
                                    ? colors.primary
                                    : colors.textSecondary
                            }
                        />
                    </Pressable>

                    <Pressable
                        onPress={() =>
                            onFeedback(message.id, "unhelpful")
                        }
                        accessibilityRole="button"
                        accessibilityLabel="Không hữu ích"
                        hitSlop={8}
                    >
                        <Ionicons
                            name={
                                message.feedback === "unhelpful"
                                    ? "thumbs-down"
                                    : "thumbs-down-outline"
                            }
                            size={21}
                            color={
                                message.feedback === "unhelpful"
                                    ? colors.error
                                    : colors.textSecondary
                            }
                        />
                    </Pressable>

                </View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        marginBottom: 18,
    },

    userContainer: {
        alignSelf: "flex-end",
        maxWidth: "85%",
        backgroundColor: colors.primary,
        paddingHorizontal: 16,
        paddingVertical: 14,
        borderRadius: 20,
        borderBottomRightRadius: 6,
    },

    aiContainer: {
        alignSelf: "flex-start",
        maxWidth: "94%",
        backgroundColor: colors.surface,
        padding: 16,
        borderRadius: 20,
        borderBottomLeftRadius: 6,
        gap: 12,
        borderWidth: 1,
        borderColor: colors.border,
    },

    aiHeader: {
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
    },

    aiAvatar: {
        width: 36,
        height: 36,
        borderRadius: 12,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },

    aiName: {
        fontSize: 16,
        fontWeight: "700",
        color: colors.text,
    },

    message: {
        fontSize: 16,
        lineHeight: 25,
        color: colors.text,
    },

    userMessage: {
        color: "#FFFFFF",
    },

    feedbackRow: {
        flexDirection: "row",
        alignItems: "center",
        gap: 20,
        marginTop: 4,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: colors.border,
    },
});