import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { radius, spacing } from "@/shared/theme";
import { palette } from "../theme";
import { Action } from "./Motion";

type Props = {
    compact: boolean;
    onQr: () => void;
    onScan: () => void;
};

export default function QuickActions({ onQr, onScan, compact }: Props) {
    const router = useRouter();
    const items = [
        { title: "Thẻ QR", icon: "qr-code-outline", onPress: onQr },
        { title: "Quét sách", icon: "scan-outline", onPress: onScan },
        { title: "In tài liệu", icon: "print-outline", onPress: () => router.navigate("/printing") },
        { title: "Thanh toán", icon: "wallet-outline", onPress: () => router.navigate("/wallet") },
    ] as const;
    return (
        <View style={[styles.row, compact && styles.grid]}>
            {items.map(({ title, icon, onPress }) => (
                <Action key={title} label={title} onPress={onPress} style={[styles.action, compact && styles.half]}>
                    <View style={styles.circle}>
                        <Ionicons name={icon} color={palette.primaryDark} size={25} />
                    </View>
                    <Text style={styles.text}>{title}</Text>
                </Action>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flexDirection: "row" },
    grid: { flexWrap: "wrap", rowGap: spacing.md },
    half: { width: "50%" },
    action: { width: "25%", alignItems: "center", gap: spacing.xs, paddingHorizontal: 2 },
    circle: { alignItems: "center", justifyContent: "center", borderRadius: radius.full, width: 50, height: 50, backgroundColor: palette.mint },
    text: { maxWidth: "100%", color: palette.ink, fontWeight: "600", fontSize: 13, textAlign: "center" },
});
