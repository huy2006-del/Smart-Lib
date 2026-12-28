import { useCallback, useRef, useState, type ComponentRef } from "react";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
    Text,
    TextInput,
    ScrollView,
    Pressable,
    View,
    StyleSheet,
    ActivityIndicator,
} from "react-native";

import { SafeAreaView } from "react-native-safe-area-context";
import { useBooks } from "../hooks/useBooks";
import { colors, spacing, radius } from "../../src/shared/theme";
import { getApiErrorMessage } from "../../src/shared/api/error";

export default function LibraryScreen() {
    const { focusSearch } = useLocalSearchParams<{ focusSearch?: string }>();
    const router = useRouter();
    const input = useRef<ComponentRef<typeof TextInput>>(null);
    const [search, setSearch] = useState("");
    const { data, isPending, error, refetch } = useBooks(search);

    useFocusEffect(useCallback(() => {
        if (focusSearch === "1") {
            input.current?.focus();
            router.setParams({ focusSearch: undefined });
        }
    }, [focusSearch, router]));

    return (
        <SafeAreaView style={styles.container}>
            <Text style={styles.title}>Thư viện</Text>
            <TextInput
                ref={input}
                style={styles.input}
                placeholder="Tìm sách, tác giả..."
                placeholderTextColor={colors.textSecondary}
                accessibilityLabel="Tìm sách, tác giả"
                returnKeyType="search"
                clearButtonMode="while-editing"
                onChangeText={text => { if (!text.trim()) setSearch(""); }}
                onSubmitEditing={event => setSearch(event.nativeEvent.text.trim())}
            />

            {isPending && <ActivityIndicator />}

            {error && (
                <Pressable accessibilityRole="button" onPress={() => void refetch()}>
                    <Text style={{ color: colors.error }}>{getApiErrorMessage(error)} · Thử lại</Text>
                </Pressable>
            )}

            <ScrollView contentContainerStyle={{ gap: spacing.md }}>
                {!error && data?.items.length === 0 && <Text>Không tìm thấy sách.</Text>}
                {data?.items.map((book) => (
                    <View key={book.id} style={styles.card}>
                        <Text style={styles.name}>{book.name}</Text>
                        <Text>{book.authors}</Text>
                        <Text style={{ color: colors.success }}>
                            Còn {book.available_copies} cuốn
                        </Text>
                    </View>
                ))}
            </ScrollView>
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
    input: {
        backgroundColor: colors.surface,
        color: colors.text,
        padding: spacing.md,
        fontSize: 16,
        borderRadius: radius.md,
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
