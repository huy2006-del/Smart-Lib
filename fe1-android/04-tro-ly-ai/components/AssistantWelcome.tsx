import {
    View,
    Text,
    Image,
    StyleSheet,
} from "react-native";

import { colors } from "../../src/shared/theme";
import SuggestedQuestions from "./SuggestedQuestions";

export default function AssistantWelcome({
    name,
    onSelect,
}: {
    name?: string;
    onSelect: (question: string) => void;
}) {
    return (
        <View style={styles.container}>

            <Image
                source={require("../assets/assistant-mark.png")}
                style={styles.illustration}
                resizeMode="contain"
            />

            <View style={styles.hero}>
                <Text style={styles.greeting}>
                    Chào {name || "bạn"},
                </Text>

                <Text style={styles.title}>
                    Hôm nay mình{" "}
                    <Text style={styles.highlight}>
                        khám phá
                    </Text>
                    {" "}gì?
                </Text>

                <Text style={styles.description}>
                    Tìm tài liệu, hỏi đáp về thư viện.
                </Text>
            </View>

            <SuggestedQuestions onSelect={onSelect} />

        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        width: "100%",
        maxWidth: 520,
        alignSelf: "center",
        paddingHorizontal: 16,
        paddingVertical: 12,
        gap: 24,
    },

    illustration: {
        width: "100%",
        height: 200,
        maxWidth: 340,
        alignSelf: "flex-end",
    },

    hero: {
        gap: 8,
    },

    greeting: {
        fontSize: 34,
        fontWeight: "800",
        letterSpacing: -1.2,
        color: colors.text,
    },

    title: {
        fontSize: 30,
        lineHeight: 38,
        fontWeight: "700",
        letterSpacing: -0.8,
        color: colors.text,
    },

    highlight: {
        color: colors.primary,
    },

    description: {
        fontSize: 16,
        lineHeight: 24,
        color: colors.textSecondary,
    },
});