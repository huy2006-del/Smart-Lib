import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Image, StyleSheet, Text, View } from "react-native";
import type { User } from "../../auth/AuthContext";
import { palette, serif } from "../theme";
import { Action } from "./Motion";

function greeting(hour: number) {
    if (hour < 5 || hour >= 18) return "Chào buổi tối";
    if (hour < 11) return "Chào buổi sáng";
    if (hour < 14) return "Chào buổi trưa";
    return "Chào buổi chiều";
}

export default function HomeHeader({ user, onNotifications, hasReminder }: {
    user: User;
    onNotifications: () => void;
    hasReminder: boolean;
}) {
    const router = useRouter();
    const [now, setNow] = useState(() => new Date());
    useEffect(() => {
        const refresh = () => setNow(new Date());
        const timer = setInterval(refresh, 60000);
        const listener = AppState.addEventListener("change", state => {
            if (state === "active") refresh();
        });
        return () => {
            clearInterval(timer);
            listener.remove();
        };
    }, []);

    const role = user.role === "lecturer" ? "Giảng viên" : "Sinh viên";
    const names = (user.fullName.trim() || user.name.trim() || role).split(/\s+/).slice(-2);
    const initials = names.map(part => part[0]).join("").toUpperCase();
    const date = now.toLocaleDateString("vi-VN", {
        weekday: "long", day: "numeric", month: "long", year: "numeric",
    });

    return (
        <View style={styles.header}>
            <View style={styles.row}>
                <Text maxFontSizeMultiplier={1.2} style={styles.logo}>UTH</Text>
                <View style={styles.divider} />
                <Text maxFontSizeMultiplier={1.2} style={styles.brand}>Smart-Lib</Text>
                <Action label="Thông báo" onPress={onNotifications} style={styles.button}>
                    <Ionicons name="notifications-outline" size={25} color={palette.ink} />
                    {hasReminder && <View style={styles.dot} />}
                </Action>
                <Action label="Mở hồ sơ" onPress={() => router.push("/profile")} style={styles.button}>
                    <View style={styles.avatar}>
                        <Text maxFontSizeMultiplier={1.2} style={styles.initials}>{initials}</Text>
                    </View>
                </Action>
            </View>
            <View style={styles.greeting}>
                <Image accessible={false} source={require("@/assets/images/home/branch.png")}
                    blurRadius={1.5} style={styles.branch} resizeMode="contain" />
                <Text style={styles.muted}>{greeting(now.getHours())} · {role}</Text>
                <Text style={styles.name} accessibilityRole="header">{names.join(" ")}!</Text>
                <Text style={styles.date}>{date.charAt(0).toUpperCase() + date.slice(1)}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    header: { paddingHorizontal: 8, gap: 12 },
    row: { flexDirection: "row", alignItems: "center" },
    logo: { fontFamily: serif, fontSize: 30, fontWeight: "bold", color: palette.teal },
    divider: { width: 1, height: 22, backgroundColor: "#92988E", marginHorizontal: 11 },
    brand: { flex: 1, fontSize: 19, fontWeight: "700", color: palette.ink, letterSpacing: -0.5 },
    button: { width: 46, height: 46, alignItems: "center", justifyContent: "center" },
    avatar: { backgroundColor: "#134F45", borderRadius: 20, width: 34, height: 34, alignItems: "center", justifyContent: "center" },
    initials: { fontSize: 14, fontWeight: "700", color: palette.surface },
    dot: { position: "absolute", right: 11, top: 9, width: 10, height: 10, borderRadius: 5, backgroundColor: palette.teal, borderColor: palette.background, borderWidth: 1.5 },
    greeting: { paddingVertical: 2, gap: 1 },
    branch: { position: "absolute", right: -50, top: -4, width: "47%", height: 92, opacity: 0.58 },
    muted: { color: "#505951", fontSize: 14 },
    name: { fontSize: 34, fontWeight: "800", letterSpacing: -1.1, color: palette.ink, width: "85%" },
    date: { color: "#505951", fontSize: 13 },
});
