import { Text, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, fontSize } from "../theme";

export default function PlaceholderScreen({
    title
}: {
    title: string;
}) {
    return (
        <SafeAreaView style={styles.container}>
            <Text style={styles.title}>{title}</Text>
        </SafeAreaView>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: colors.background,
    },
    title: {
        color: colors.primary,
        fontSize: fontSize.title,
        fontWeight: "bold",
    },
});