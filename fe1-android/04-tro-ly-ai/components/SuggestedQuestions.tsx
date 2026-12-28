import {
    View,
    Text,
    Pressable,
    StyleSheet,
} from "react-native";

import Ionicons from "@expo/vector-icons/Ionicons";
import { colors } from "../../src/shared/theme";

const questions = [
    {
        label: "Tìm sách C++",
        text: "Gợi ý cho tôi sách về lập trình C++",
    },
    {
        label: "Kiểm tra hạn mức mượn",
        text: "Tôi còn được mượn bao nhiêu sách?",
    },
    {
        label: "Hướng dẫn gia hạn",
        text: "Làm thế nào để gia hạn sách?",
    },
];

export default function SuggestedQuestions({
    onSelect,
}: {
    onSelect: (question: string) => void;
}) {
    return (
        <View style={styles.container}>

            {questions.map((question, index) => (
                <Pressable
                    key={question.label}
                    accessibilityRole="button"
                    onPress={() => onSelect(question.text)}
                    style={({ pressed }) => [
                        styles.row,

                        index !== questions.length - 1
                        && styles.divider,

                        pressed && styles.pressed,
                    ]}
                >
                    <Text style={styles.label}>
                        {question.label}
                    </Text>

                    <Ionicons
                        name="arrow-forward-outline"
                        size={24}
                        color={colors.primary}
                    />
                </Pressable>
            ))}

        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        marginTop: 4,
    },

    row: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        paddingVertical: 16,
        paddingHorizontal: 4,
        minHeight: 56,
        gap: 12,
    },

    label: {
        flex: 1,
        fontSize: 17,
        fontWeight: "500",
        color: colors.text,
    },

    divider: {
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
    },

    pressed: {
        backgroundColor: colors.primaryLight,
    },
});