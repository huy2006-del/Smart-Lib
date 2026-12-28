import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { palette } from "../theme";
import { Action } from "./Motion";

type Props = {
    onQr: () => void;
    onScan: () => void;
    onPayment: () => void;
};

export default function QuickActions({ onQr, onScan, onPayment }: Props) {
    const router = useRouter();
    const items = [
        { title: "Thẻ QR", icon: "qr-code-outline", onPress: onQr },
        { title: "Quét sách", icon: "scan-outline", onPress: onScan },
        { title: "In tài liệu", icon: "print-outline", onPress: () => router.navigate("/printing") },
        { title: "Thanh toán", icon: "wallet-outline", onPress: onPayment },
    ] as const;
    return (
        <View style={styles.row}>
            {items.map(({ title, icon, onPress }) => (
                <Action key={title} label={title} onPress={onPress} style={styles.action}>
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
    action: { flex: 1, alignItems: "center", gap: 5 },
    circle: { alignItems: "center", justifyContent: "center", borderRadius: 26, width: 50, height: 50, backgroundColor: palette.mint },
    text: { color: palette.ink, fontWeight: "600", fontSize: 13, textAlign: "center" },
});
