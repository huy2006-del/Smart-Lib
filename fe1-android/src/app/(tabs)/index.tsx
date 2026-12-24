import { View, Text, Pressable, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";

import { colors, spacing } from "../../shared/theme";

export default function HomeScreen() {
    const router = useRouter();

    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.header}>
                <View>
                    <Text style={styles.greeting}>Chào buổi sáng</Text>
                    <Text style={styles.name}>Minh Anh</Text>
                </View>

                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Mở hồ sơ"
                    style={styles.avatar}
                    onPress={() => router.push("/profile")}
                >
                    <Text style={styles.avatarText}>MA</Text>
                </Pressable>
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.background,
    },
    header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        padding: spacing.lg,
    },
    greeting: {
        color: colors.textSecondary,
        fontSize: 12,
    },
    name: {
        color: colors.text,
        fontSize: 20,
        fontWeight: "bold",
    },
    avatar: {
        width: 48,
        height: 48,
        borderRadius: 24,
        backgroundColor: "#FDE9CC",
        alignItems: "center",
        justifyContent: "center",
    },
    avatarText: {
        color: colors.accent,
        fontWeight: "bold",
    },
});