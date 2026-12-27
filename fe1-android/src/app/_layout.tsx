import { Stack } from "expo-router";
import QueryProvider from "../shared/api/QueryProvider";
import { AuthProvider, useAuth } from "../feature/auth/AuthContext";
import ConsentGateModal from "../../03-vi-tai-khoan/auth/components/ConsentGateModal";

function RootNavigator() {
    const { user } = useAuth();

    const isLoggedIn = user !== null;

    return (
        <>
            <Stack screenOptions={{ headerShown: false }}>
                <Stack.Protected guard={!isLoggedIn}>
                    <Stack.Screen name="login" />
                </Stack.Protected>

                <Stack.Protected guard={isLoggedIn}>
                    <Stack.Screen name="(tabs)" />

                    <Stack.Screen
                        name="profile"
                        options={{
                            headerShown: true,
                            title: "Hồ sơ cá nhân",
                            headerStyle: { backgroundColor: "#FBF7F0" },
                            headerTintColor: "#142322",
                            headerShadowVisible: false,
                        }}
                    />
                </Stack.Protected>
            </Stack>

            {isLoggedIn ? <ConsentGateModal /> : null}
        </>
    );
}

export default function RootLayout() {
    return (
        <QueryProvider>
            <AuthProvider>
                <RootNavigator />
            </AuthProvider>
        </QueryProvider>
    );
}
