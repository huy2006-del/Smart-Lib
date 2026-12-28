import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import type { Book } from "../../../../01-thu-vien/types/book";
import { getApiErrorMessage } from "@/shared/api/error";
import type { HomeData } from "../hooks/useHomeData";
import { palette, serif } from "../theme";
import { Action, Skeleton } from "./Motion";

type Props = Pick<HomeData, "books"> & {
    width: number;
    onSelect: (book: Book) => void;
};

export default function FeaturedBooks({ books, width, onSelect }: Props) {
    const items = books.data?.items ?? [];
    const size = Math.round((width - 64) / 3);
    const dimensions = { width: size, height: Math.round(size * 4 / 3) };
    return (
        <View>
            <Text accessibilityRole="header" style={styles.heading}>Sách nổi bật</Text>
            {books.isError ? (
                <Action style={styles.state} label="Thử lại tải sách nổi bật" onPress={() => void books.refetch()}>
                    <Text style={styles.muted}>{getApiErrorMessage(books.error)}</Text>
                    <Text style={styles.link}>Thử lại</Text>
                </Action>
            ) : books.isPending ? (
                <View style={styles.row}>{[0, 1, 2].map(key => <Skeleton key={key} style={dimensions} />)}</View>
            ) : !items.length ? (
                <Text style={[styles.muted, styles.state]}>Thư viện chưa có đầu sách nào.</Text>
            ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                    {items.map((book, index) => {
                        const panel = index % 3;
                        return (
                            <Action key={book.id} label={book.name} onPress={() => onSelect(book)} style={styles.item}>
                                <View style={[styles.cover, dimensions]}>
                                    <Image source={require("@/assets/images/home/covers.jpg")} accessible={false}
                                        resizeMode="stretch" style={[styles.art, { left: -panel * size }]} />
                                    <View style={styles.spine} />
                                    <Text style={[styles.title, { fontSize: size * 0.137 },
                                        panel === 1 && styles.lightCover]} numberOfLines={5} maxFontSizeMultiplier={1.1}>
                                        {book.name}
                                    </Text>
                                </View>
                                {items.length === 1 && (
                                    <View style={{ width: width - size - 52, gap: 6 }}>
                                        <Text style={styles.name}>{book.name}</Text>
                                        {book.authors && <Text style={styles.muted}>{book.authors}</Text>}
                                        <Text style={styles.link}>Xem thông tin →</Text>
                                    </View>
                                )}
                            </Action>
                        );
                    })}
                </ScrollView>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    heading: { fontSize: 20, fontWeight: "800", letterSpacing: -0.5, color: palette.ink, paddingLeft: 6 },
    row: { flexDirection: "row", gap: 20, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 18 },
    item: { flexDirection: "row", gap: 20, alignItems: "center" },
    cover: { overflow: "hidden", borderRadius: 3, backgroundColor: palette.primaryDark,
        boxShadow: "-3px 7px 10px rgba(55,38,15,0.29)" },
    art: { position: "absolute", height: "100%", width: "300%" },
    spine: { position: "absolute", height: "100%", width: 7, backgroundColor: "#151A142F",
        borderLeftWidth: 2, borderLeftColor: "#FFFFFF50", borderRightWidth: 1, borderRightColor: "#151A144D" },
    title: { fontFamily: serif, fontWeight: "bold", color: "#FFFBF1", marginTop: "14%", paddingHorizontal: "12%",
        textShadowColor: "#051915", textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
    lightCover: { marginTop: "40%", color: palette.ink, textShadowRadius: 0, textShadowColor: "transparent" },
    state: { padding: 16, gap: 6 },
    name: { fontSize: 17, fontWeight: "700", color: palette.ink },
    muted: { color: palette.textSecondary },
    link: { color: palette.teal, fontWeight: "600", fontSize: 13 },
});
