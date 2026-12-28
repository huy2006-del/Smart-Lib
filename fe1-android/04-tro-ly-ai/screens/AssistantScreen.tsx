import { useRef, useState } from "react";
import { useRouter } from "expo-router";

import {
    View,
    Text,
    FlatList,
    StyleSheet,
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";

import AssistantHeader from "../components/AssistantHeader";
import AssistantWelcome from "../components/AssistantWelcome";
import ChatBubble from "../components/ChatBubble";
import ChatInput from "../components/ChatInput";

import { useAssistant } from "../hooks/useAssistant";

import type {
    ChatMessage,
    AssistantFeedback,
} from "../types/assistant";

import {
    colors,
    spacing,
    fontSize,
} from "../../src/shared/theme";

type AssistantScreenProps = {
    onClose?: () => void;
    isExpanded?: boolean;
    onToggleExpand?: () => void;
};

export default function AssistantScreen({
    onClose,
    isExpanded = false,
    onToggleExpand,
}: AssistantScreenProps = {}) {

    const [input, setInput] = useState("");

    const [messages, setMessages] = useState<ChatMessage[]>([]);

    const router = useRouter();

    const assistant = useAssistant();

    const listRef = useRef<FlatList<ChatMessage>>(null);

    const nextId = useRef(0);

    // Gửi tin nhắn
    const sendMessage = (message: string) => {
        const content = message.trim();

        if (!content || assistant.isPending) return;

        const userMessage: ChatMessage = {
            id: String(++nextId.current),
            role: "user",
            content,
            createdAt: new Date().toISOString(),
        };

        setMessages((prev) => [...prev, userMessage]);

        setInput("");

        assistant.mutate(
            { message: content },
            {
                onSuccess: (data) => {
                    const aiMessage: ChatMessage = {
                        id: String(++nextId.current),
                        role: "assistant",
                        content: data.reply,
                        createdAt: new Date().toISOString(),
                        recommendedBooks: data.recommendedBooks,
                    };

                    setMessages((prev) => [
                        ...prev,
                        aiMessage,
                    ]);
                },
            }
        );
    };

    // Nhấn nút gửi
    const handleSend = () => {
        sendMessage(input);
    };

    // Tạo cuộc trò chuyện mới
    const handleNewChat = () => {
        if (assistant.isPending) return;

        setMessages([]);
        setInput("");
        assistant.reset();
    };

    // Đánh giá câu trả lời AI
    const handleFeedback = (
        messageId: string,
        feedback: AssistantFeedback
    ) => {
        setMessages((prev) =>
            prev.map((message) =>
                message.id === messageId
                    ? { ...message, feedback }
                    : message
            )
        );
    };

    // Chuyển sang thư viện khi chọn sách
    const handleBookPress = () => {
        onClose?.();
        router.push("/library");
    };

    return (
        <SafeAreaView
            style={styles.container}
            edges={!onClose ? ["top"] : isExpanded ? ["top", "bottom"] : []}
        >
            <KeyboardAvoidingView
                style={styles.container}
                behavior={
                    Platform.OS === "ios"
                        ? "padding"
                        : undefined
                }
            >
                <AssistantHeader
                    onNewChat={handleNewChat}
                    disabled={assistant.isPending}
                    onClose={onClose}
                    isExpanded={isExpanded}
                    onToggleExpand={onToggleExpand}
                />

                <FlatList
                    ref={listRef}
                    style={styles.list}
                    data={messages}
                    keyExtractor={(item) => item.id}
                    contentContainerStyle={styles.messageList}
                    keyboardShouldPersistTaps="handled"

                    renderItem={({ item }) => (
                        <ChatBubble
                            message={item}
                            onBookPress={handleBookPress}
                            onFeedback={handleFeedback}
                        />
                    )}

                    onContentSizeChange={() => {
                        if (messages.length > 0) {
                            listRef.current?.scrollToEnd({
                                animated: true,
                            });
                        }
                    }}

                    ListEmptyComponent={
                        <AssistantWelcome
                            onSelect={sendMessage}
                        />
                    }

                    ListFooterComponent={
                        assistant.isPending ? (
                            <View style={styles.loading}>
                                <ActivityIndicator
                                    color={colors.primary}
                                />

                                <Text style={styles.subtitle}>
                                    Đang trả lời...
                                </Text>
                            </View>
                        ) : undefined
                    }
                />

                {assistant.isError && (
                    <Text style={styles.error}>
                        {assistant.error.message}
                    </Text>
                )}

                <ChatInput
                    value={input}
                    onChangeText={setInput}
                    onSend={handleSend}
                    disabled={assistant.isPending}
                />

            </KeyboardAvoidingView>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },

    list: {
        flex: 1,
    },

    subtitle: {
        fontSize: fontSize.sm,
        color: colors.textSecondary,
    },

    messageList: {
        padding: spacing.md,
        flexGrow: 1,
    },

    loading: {
        flexDirection: "row",
        alignItems: "center",
        gap: spacing.sm,
        padding: spacing.md,
    },

    error: {
        color: colors.error,
        padding: spacing.md,
    },
});