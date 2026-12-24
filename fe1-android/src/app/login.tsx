import { Text, View, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../feature/auth/AuthContext";
import AppButton from "../shared/components/AppButton";
import { colors, spacing, radius } from "../shared/theme";
import { env } from "../shared/config/env";

export default function LoginScreen() {
    const { signInMock } = useAuth();

    return (
        <SafeAreaView style={styles.container}>
            <Text style={styles.title}>Smart-Lib</Text>

            <Text style={styles.subtitle}>
                Mượn sách, in tài liệu, không cần xếp hàng.
            </Text>

            <View style={styles.card}>
                {env.dataMode === "mock" ? (
                    <>
                        <Text style={styles.label}>
                            Đăng nhập thử nghiệm
                        </Text>

                        <AppButton
                            title="Sinh viên"
                            onPress={() => signInMock("student")}
                        />

                        <AppButton
                            title="Giảng viên"
                            onPress={() => signInMock("lecturer")}
                        />
                    </>
                ) : (
                    <Text>
                        Google Sign-In chưa được tích hợp.
                    </Text>
                )}
            </View>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: colors.primary,
        justifyContent: "center",
        padding: spacing.lg,
        gap: spacing.md,
    },
    title: {
        color: colors.surface,
        fontSize: 34,
        fontWeight: "bold",
    },
    subtitle: {
        color: colors.primaryLight,
        fontSize: 16,
    },
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        padding: spacing.lg,
        gap: spacing.md,
    },
    label: {
        color: colors.text,
        fontSize: 16,
        fontWeight: "bold",
    },
});