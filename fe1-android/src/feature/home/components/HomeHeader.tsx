import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { AppState, Image, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import type { User } from "../../auth/AuthContext";
import { useUnreadNoticeCount } from "../../../../03-vi-tai-khoan/payment/hooks/usePayment";
import { env } from "@/shared/config/env";
import { fontSize, radius, spacing } from "@/shared/theme";
import { contentInset, palette, serif } from "../theme";
import { Action } from "./Motion";

const timeZone = "Asia/Ho_Chi_Minh";
const vietnamDay = new Intl.DateTimeFormat("vi-VN", {
    timeZone, weekday: "long", day: "numeric", month: "long", year: "numeric",
});
const vietnamHour = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", hourCycle: "h23",
});

function greeting(hour: number) {
    if (hour < 5 || hour >= 18) return "Chào buổi tối";
    if (hour < 11) return "Chào buổi sáng";
    if (hour < 14) return "Chào buổi trưa";
    return "Chào buổi chiều";
}

// TV1 quy đổi STAFF thành lecturer và nhóm lạ thành student trong user.role.
function groupLabel(user: User) {
    switch (user.userGroup?.trim().toUpperCase() || user.backendRole?.trim().toUpperCase()) {
        case "STUDENT": return "Sinh viên";
        case "LECTURER": return "Giảng viên";
        case "STAFF": return "Nhân viên";
        default: return "Bạn đọc";
    }
}

type HeaderProps = {
    user: User;
    onProfile: () => void;
    onReminders: () => void;
};

// TV4 chỉ hỗ trợ mock. Tách component để tránh gọi dịch vụ chưa có trong chế độ API.
function NoticeBell() {
    const router = useRouter();
    const unread = useUnreadNoticeCount();
    return (
        <Action label={unread > 0 ? `Thông báo, ${unread} chưa đọc` : "Thông báo"} style={styles.button}
            onPress={() => router.navigate({ pathname: "/wallet", params: { view: "notices" } })}>
            <Ionicons name="notifications-outline" size={25} color={palette.ink} />
            {unread > 0 && <View style={styles.dot} />}
        </Action>
    );
}

export default function HomeHeader({ user, onProfile, onReminders }: HeaderProps) {
    const { width, fontScale } = useWindowDimensions();
    const compact = width / fontScale < 340;
    const [now, setNow] = useState<Date | null>(null);
    useEffect(() => {
        // Chỉ đọc giờ sau khi mount, cập nhật tại đầu giờ và khi trở lại ứng dụng.
        const hour = 60 * 60 * 1000;
        function refresh() {
            clearTimeout(timer);
            const current = new Date();
            setNow(current);
            timer = setTimeout(refresh, hour - current.getTime() % hour);
        }
        let timer = setTimeout(refresh, 0);
        const listener = AppState.addEventListener("change", state => {
            if (state === "active") refresh();
        });
        return () => {
            clearTimeout(timer);
            listener.remove();
        };
    }, []);

    const role = groupLabel(user);
    const fullName = user.fullName?.trim() || user.name?.trim() || "Bạn đọc";
    const names = fullName.split(/\s+/).slice(-2);
    const initials = names.map(part => Array.from(part)[0]).join("").toLocaleUpperCase("vi-VN");
    const date = now ? vietnamDay.format(now) : "";
    const welcome = now ? greeting(Number(vietnamHour.format(now))) : "Xin chào";

    return (
        <View style={styles.header}>
            <View style={styles.row}>
                <Text maxFontSizeMultiplier={1.15} style={[styles.logo, compact && styles.smallLogo]}>UTH</Text>
                <View style={styles.divider} />
                <Text maxFontSizeMultiplier={1.15} adjustsFontSizeToFit numberOfLines={1}
                    style={[styles.brand, compact && styles.smallBrand]}>Smart-Lib</Text>
                {env.dataMode === "mock" ? <NoticeBell /> : (
                    <Action label="Nhắc hạn trả sách" onPress={onReminders} style={styles.button}>
                        <Ionicons name="notifications-outline" size={25} color={palette.ink} />
                    </Action>
                )}
                <Action label="Mở hồ sơ" onPress={onProfile} style={styles.button}>
                    <View style={styles.avatar}>
                        <Text maxFontSizeMultiplier={1.2} style={styles.initials}>{initials}</Text>
                    </View>
                </Action>
            </View>
            <View style={styles.greeting}>
                <Image accessible={false} source={require("@/assets/images/home/branch.png")}
                    blurRadius={1.5} style={[styles.branch, compact && styles.faint]} resizeMode="contain" />
                <Text style={styles.muted}>{welcome} · {role}</Text>
                <Text style={[styles.name, compact && styles.smallName]} accessibilityRole="header"
                    accessibilityLabel={fullName} numberOfLines={2} adjustsFontSizeToFit>{names.join(" ")}!</Text>
                <Text style={styles.date}>{date ? date.charAt(0).toUpperCase() + date.slice(1) : " "}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    header: { paddingHorizontal: contentInset, gap: spacing.sm + spacing.xs },
    row: { flexDirection: "row", alignItems: "center" },
    logo: { fontFamily: serif, fontSize: 30, fontWeight: "bold", color: palette.teal },
    divider: { width: 1, height: 22, backgroundColor: "#92988E", marginHorizontal: 11 },
    brand: { flex: 1, fontSize: 19, fontWeight: "700", color: palette.ink, letterSpacing: -0.5 },
    button: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
    smallLogo: { fontSize: 24 },
    smallBrand: { fontSize: 16 },
    smallName: { fontSize: 28, width: "100%" },
    faint: { opacity: 0.2 },
    avatar: { backgroundColor: palette.primaryDark, borderRadius: radius.full, width: 34, height: 34, alignItems: "center", justifyContent: "center" },
    initials: { fontSize: 14, fontWeight: "700", color: palette.surface },
    dot: { position: "absolute", right: 11, top: 9, width: 10, height: 10, borderRadius: 5, backgroundColor: palette.teal, borderColor: palette.background, borderWidth: 1.5 },
    greeting: { paddingVertical: 2, gap: 1 },
    branch: { position: "absolute", right: -50, top: -4, width: "47%", height: 92, opacity: 0.58 },
    muted: { color: "#505951", fontSize: fontSize.sm },
    name: { fontSize: fontSize.hero, fontWeight: "800", letterSpacing: -1.1, color: palette.ink, width: "85%" },
    date: { color: "#505951", fontSize: 13 },
});
