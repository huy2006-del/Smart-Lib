import {
    Text,
    View,
    StyleSheet,
    ActivityIndicator,
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import { useBooks } from "../hooks/useBooks";
import { colors, spacing, radius } from "../../src/shared/theme";
import { getApiErrorMessage } from "../../src/shared/api/error";

export default function LibraryScreen() {
    const { data, isPending, error } = useBooks();

    return (
        <SafeAreaView style={styles.container}>
            <Text style={styles.title}>Thư viện</Text>

            {isPending && <ActivityIndicator />}

            {error && (
                <Text style={{ color: colors.error }}>
                    {getApiErrorMessage(error)}
                </Text>
            )}

            {data?.items.map((book) => (
                <View key={book.id} style={styles.card}>
                    <Text style={styles.name}>{book.name}</Text>
                    <Text>{book.authors}</Text>

                    <Text style={{ color: colors.success }}>
                        Còn {book.available_copies} cuốn
                    </Text>
                </View>
            ))}
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        padding: spacing.md,
        backgroundColor: colors.background,
        gap: spacing.md,
    },
    title: {
        fontSize: 28,
        fontWeight: "bold",
        color: colors.primary,
    },
    card: {
        backgroundColor: colors.surface,
        padding: spacing.md,
        borderRadius: radius.md,
        gap: spacing.sm,
    },
    name: {
        color: colors.text,
        fontSize: 16,
        fontWeight: "bold",
    },
});