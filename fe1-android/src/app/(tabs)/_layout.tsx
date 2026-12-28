import { Tabs } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { View, StyleSheet } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import type { ComponentProps } from "react";
import { palette as colors } from "../../feature/home/theme";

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
    const insets = useSafeAreaInsets();
    return (
        <Tabs
            screenOptions={{
                headerShown: false,
                tabBarActiveTintColor: colors.primary,
                tabBarInactiveTintColor: colors.textSecondary,
                tabBarLabelPosition: "below-icon",
                tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
                tabBarIconStyle: {
                    width: 56,
                    height: 30,
                },
                tabBarStyle: {
                    height: 62 + insets.bottom,
                    backgroundColor: colors.surface,
                    borderTopColor: colors.border,
                    paddingTop: 3,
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
                    title: "Trợ lý",
                    tabBarIcon: ({ focused }) => (
                        <TabIcon name="sparkles-outline" focused={focused} />
                    ),
                }}
            />
        </Tabs>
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
        backgroundColor: colors.mint,
    },
});
