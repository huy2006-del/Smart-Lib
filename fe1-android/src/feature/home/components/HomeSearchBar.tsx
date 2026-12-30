import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { radius } from "@/shared/theme";
import { contentInset, palette } from "../theme";
import { Action } from "./Motion";

export default function HomeSearchBar({ onScan }: { onScan: () => void }) {
    const router = useRouter();
    return (
        <View style={styles.bar}>
            <Action label="Mở danh mục thư viện" style={styles.search}
                onPress={() => router.navigate("/library")}>
                <Ionicons name="search-outline" size={24} color={palette.ink} />
                <Text style={styles.text}>Tra cứu thư viện</Text>
            </Action>
            <View style={styles.line} />
            <Action label="Quét mã vạch" style={styles.scan} onPress={onScan}>
                <Ionicons name="scan-outline" size={24} color={palette.ink} />
            </Action>
        </View>
    );
}

const styles = StyleSheet.create({
    bar: {
        flexDirection: "row", marginHorizontal: contentInset, alignItems: "center",
        backgroundColor: "#FFFCF8", borderColor: "#E6DED0", borderWidth: 1,
        borderRadius: radius.lg, boxShadow: "0 5px 12px rgba(75,53,24,0.12)",
    },
    search: { flexDirection: "row", alignItems: "center", flex: 1, paddingHorizontal: 14, gap: 12, minHeight: 48 },
    text: { flex: 1, color: "#535957", fontSize: 15 },
    line: { backgroundColor: "#D3CBBB", height: 23, width: 1 },
    scan: { alignItems: "center", justifyContent: "center", width: 53, minHeight: 48 },
});
