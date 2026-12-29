import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { Image, StyleSheet, Text, View } from "react-native";
import { palette, serif } from "../theme";
import { Action } from "./Motion";

export default function HeroBanner({ width }: { width: number }) {
    const router = useRouter();
    const size = width * 0.069;
    return (
        <Action label="Một thư viện, ngàn kết nối. Khám phá sách"
            style={[styles.hero, { minHeight: width * 0.49 }]}
            onPress={() => router.navigate("/library")}>
            <Image style={styles.image} resizeMode="stretch"
                source={require("@/assets/images/home/books.jpg")} accessible={false} />
            <View style={styles.copy}>
                <Text adjustsFontSizeToFit numberOfLines={3} maxFontSizeMultiplier={1.05}
                    style={[styles.title, { fontSize: size, lineHeight: size * 1.19 }]}>
                    {"Một thư viện,\nngàn\nkết nối."}
                </Text>
                <View style={styles.link}>
                    <Text maxFontSizeMultiplier={1.1} numberOfLines={1} adjustsFontSizeToFit
                        style={[styles.label, { fontSize: Math.max(12, width * 0.036) }]}>
                        Khám phá sách
                    </Text>
                    <Ionicons name="arrow-forward" size={16} color={palette.primaryDark} />
                </View>
            </View>
        </Action>
    );
}

const styles = StyleSheet.create({
    image: { position: "absolute", width: "100%", height: "100%" },
    hero: { overflow: "hidden", borderRadius: 19, backgroundColor: "#E3E5CA", justifyContent: "center" },
    copy: { paddingLeft: "4.5%", paddingVertical: 14, gap: 12 },
    title: { maxWidth: "45%", color: palette.ink, fontFamily: serif, fontWeight: "bold", letterSpacing: -0.6 },
    link: { flexDirection: "row", maxWidth: "43%", gap: 5, alignItems: "center" },
    label: { flexShrink: 1, color: palette.primaryDark, fontWeight: "700", paddingBottom: 2, borderBottomWidth: 1.4, borderColor: palette.primaryDark },
});
