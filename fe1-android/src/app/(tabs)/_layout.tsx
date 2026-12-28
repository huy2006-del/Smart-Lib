import { Tabs, useRouter, usePathname } from "expo-router";
import { View, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";
import { colors } from "../../shared/theme";
import FloatingAssistant from "../../../04-tro-ly-ai/components/FloatingAssistant";
type IconName = ComponentProps<typeof Ionicons>["name"];

function TabIcon({
    name,
    focused,
}: {
    name: IconName;
    focused: boolean;
}) {
    return (
        <View style={[
            styles.icon,
            focused && styles.activeIcon
        ]}>
            <Ionicons
                name={name}
                size={24}
                color={
                    focused
                        ? colors.primary
                        : colors.textSecondary
                }
            />
        </View>
    );
}

export default function TabLayout() {
    const router = useRouter();
    const pathname = usePathname();

    return (
        <View style={{ flex: 1 }}>
            <Tabs
                screenOptions={{
                    headerShown: false,
                    tabBarActiveTintColor: colors.primary,
                    tabBarInactiveTintColor: colors.textSecondary,
                    tabBarLabelPosition: "below-icon",
                    tabBarLabelStyle: { fontSize: 11 },
                    tabBarIconStyle: {
                        width: 56,
                        height: 30,
                    },
                    tabBarStyle: {
                        backgroundColor: colors.surface,
                        borderTopColor: colors.border,
                        paddingTop: 6,
                    },
                }}
            >
                <Tabs.Screen
                    name="index"
                    options={{
                        title: "Trang chủ",
                        tabBarIcon: ({ focused }) => (
                            <TabIcon
                                name="home-outline"
                                focused={focused}
                            />
                        ),
                    }}
                />

                <Tabs.Screen
                    name="library"
                    options={{
                        title: "Thư viện",
                        tabBarIcon: ({ focused }) => (
                            <TabIcon name="book-outline" focused={focused} />
                        ),
                    }}
                />

                <Tabs.Screen
                    name="printing"
                    options={{
                        title: "In ấn",
                        tabBarIcon: ({ focused }) => (
                            <TabIcon name="print-outline" focused={focused} />
                        ),
                    }}
                />

                <Tabs.Screen
                    name="wallet"
                    options={{
                        title: "Ví",
                        tabBarIcon: ({ focused }) => (
                            <TabIcon name="wallet-outline" focused={focused} />
                        ),
                    }}
                />

                <Tabs.Screen
                    name="assistant"
                    options={{
                        href: null,
                    }}
                />
            </Tabs>

            {(pathname === "/" || pathname === "/library") && (
                <FloatingAssistant />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    icon: {
        width: 56,
        height: 30,
        borderRadius: 15,
        alignItems: "center",
        justifyContent: "center",
    },
    activeIcon: {
        backgroundColor: colors.primaryLight,
    },
});