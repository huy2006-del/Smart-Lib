import {
    View,
    Text,
    Image,
    Pressable,
    StyleSheet,
} from "react-native";
import type { ImageSourcePropType } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors } from "../../src/shared/theme";
import type { RecommendedBook } from "../types/assistant";
const mockCovers: Record<string, ImageSourcePropType | undefined> = {
    "mock-book-1": require("../assets/dsa-cover.png"),
    "mock-book-2": require("../assets/algorithm-cover.png"),
};
export default function BookRecommendation({
    book,
    onPress,
}: {
    book: RecommendedBook;
    onPress: (bookId: string) => void;
}) {
    const coverSource = book.coverUrl
        ? { uri: book.coverUrl }
        : mockCovers[book.id];
    return (
        <Pressable
            style={styles.container}
            onPress={() => onPress(book.id)}
        >
            {coverSource ? (
                <Image
                    source={coverSource}
                    style={styles.cover}
                    resizeMode="cover"
                />
            ) : (
                <View style={styles.placeholder}>
                    <Ionicons
                        name="book-outline"
                        size={28}
                        color={colors.primary}
                    />
                </View>
            )}
            <View style={styles.details}>
                <Text style={styles.title}>
                    {book.title}
                </Text>

                <Text style={styles.author}>
                    {book.author}
                </Text>

                <Text
                    style={{
                        color:
                            book.availability === "available"
                                ? colors.success
                                : book.availability === "unavailable"
                                    ? colors.error
                                    : colors.textSecondary,
                    }}
                >
                    {book.availabilityLabel}
                </Text>

                <Text style={styles.link}>
                    Xem sách →
                </Text>
            </View>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    container: {
        flexDirection: "row",
        gap: 12,
        paddingVertical: 14,
        borderTopWidth: 1,
        borderTopColor: colors.border,
    },

    cover: {
        width: 78,
        height: 110,
        borderRadius: 8,
    },

    placeholder: {
        width: 78,
        height: 110,
        borderRadius: 8,
        backgroundColor: colors.primaryLight,
        alignItems: "center",
        justifyContent: "center",
    },

    details: {
        flex: 1,
        gap: 6,
    },

    title: {
        fontSize: 16,
        fontWeight: "700",
        color: colors.text,
    },

    author: {
        fontSize: 14,
        color: colors.textSecondary,
    },

    link: {
        color: colors.primary,
        fontWeight: "600",
    },
});