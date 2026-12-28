import { useRouter } from "expo-router";
import { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, useWindowDimensions } from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/feature/auth/AuthContext";
import { spacing } from "@/shared/theme";
import ActivitySummary from "../components/ActivitySummary";
import FeaturedBooks from "../components/FeaturedBooks";
import HeroBanner from "../components/HeroBanner";
import HomeHeader from "../components/HomeHeader";
import HomeSearchBar from "../components/HomeSearchBar";
import HomeSheet, { type Sheet } from "../components/HomeSheet";
import { MotionProvider, Section } from "../components/Motion";
import QuickActions from "../components/QuickActions";
import { useHomeData } from "../hooks/useHomeData";
import { palette } from "../theme";

export default function HomeScreen() {
    const { user } = useAuth();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const window = useWindowDimensions();
    const width = Math.min(560, window.width - insets.left - insets.right) - spacing.md * 2;
    const [sheet, setSheet] = useState<Sheet | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const { books, loans, quota, refresh } = useHomeData(user?.id ?? "");

    if (!user) return null;

    function onRefresh() {
        if (refreshing) return;
        setRefreshing(true);
        void refresh().finally(() => setRefreshing(false));
    }

    const scan = () => setSheet("scan");
    const hasReminder = !loans.isError && Boolean(loans.data?.upcoming.length || loans.data?.open.some(item => item.overdue));

    return (
        <SafeAreaView edges={["top", "left", "right"]} style={styles.screen}>
            <MotionProvider>
                <ScrollView
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={styles.content}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh}
                        colors={[palette.teal]} tintColor={palette.teal} />}
                >
                    <Section order={0}>
                        <HomeHeader user={user} hasReminder={hasReminder} onNotifications={() => setSheet("notifications")} />
                    </Section>
                    <Section order={1}><HomeSearchBar onScan={scan} /></Section>
                    <Section order={2}><HeroBanner width={width} /></Section>
                    <Section order={3}>
                        <QuickActions onQr={() => setSheet("qr")} onScan={scan} onPayment={() => setSheet("payment")} />
                    </Section>
                    <Section order={4}>
                        <ActivitySummary loans={loans} quota={quota} compact={width / window.fontScale < 325}
                            onDetails={() => setSheet("activity")} />
                    </Section>
                    <Section order={5}><FeaturedBooks books={books} width={width} onSelect={setSheet} /></Section>
                </ScrollView>
                {sheet && <HomeSheet sheet={sheet} active={user.status === "ACTIVE"} close={() => setSheet(null)}
                    refresh={onRefresh} refreshing={refreshing}
                    loans={loans} quota={quota} openLibrary={() => {
                        setSheet(null);
                        router.navigate("/library");
                    }} />}
            </MotionProvider>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: palette.background },
    content: { alignSelf: "center", width: "100%", maxWidth: 560, padding: spacing.md, gap: spacing.md },
});
