import { View, Text, StyleSheet } from "react-native";

import { useAuth } from "../feature/auth/AuthContext";
import AppButton from "../shared/components/AppButton";
import { colors, spacing } from "../shared/theme";

export default function ProfileScreen() {
    const { user, signOut } = useAuth();

    return (
        <View style={styles.container}>
            <Text style={styles.name}>{user?.name}</Text>

            <Text>
                {user?.role === "student"
                    ? "Sinh viên"
                    : "Giảng viên"}
            </Text>

            <AppButton
                title="Đăng xuất"
                onPress={signOut}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        padding: spacing.lg,
        backgroundColor: colors.background,
        gap: spacing.md,
    },
    name: {
        fontSize: 24,
        color: colors.primary,
        fontWeight: "bold",
    },
});