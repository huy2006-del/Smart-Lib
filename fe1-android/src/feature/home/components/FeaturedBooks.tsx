import { useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import type { Book } from "../../../../01-thu-vien/types/book";
import { getApiErrorMessage } from "@/shared/api/error";
import { fontSize, spacing } from "@/shared/theme";
import type { HomeData } from "../hooks/useHomeData";
import { contentInset, palette, sectionHeading, serif } from "../theme";
import { Action, Skeleton } from "./Motion";

type Props = Pick<HomeData, "books"> & {
    width: number;
    onSelect: (book: Book) => void;
};

const maxBooks = 8;
const coverGap = 20;
const rowInset = 12;

// Trường bìa chưa bắt buộc trong kiểu Book hiện tại của TV2.
type CoverBook = Book & { cover_url?: string | null; coverUrl?: string | null };

function BookCover({ book, panel, size, single }: {
    book: CoverBook;
    panel: number;
    size: number;
    single: boolean;
}) {
    const uri = book.cover_url ?? book.coverUrl;
    const [failedUri, setFailedUri] = useState<string>();
    const hasCover = typeof uri === "string" && /^https?:\/\//i.test(uri) && uri !== failedUri;
    return (
        <View style={{ width: size, gap: 8 }}>
            <View style={[styles.cover, { height: Math.round(size * 4 / 3) }]}>
                {hasCover ? (
                    <Image source={{ uri }} style={styles.photo} resizeMode="contain"
                        accessible={false} onError={() => setFailedUri(uri)} />
                ) : (
                    <>
                        <Image source={require("@/assets/images/home/covers.jpg")} accessible={false}
                            resizeMode="stretch" style={[styles.art, { left: -panel * size }]} />
                        <View style={styles.spine} />
                        <Text style={[styles.title, { fontSize: Math.max(12, size * 0.137) },
                            panel === 1 && styles.lightCover]} numberOfLines={5} maxFontSizeMultiplier={1.1}>
                            {book.name}
                        </Text>
                    </>
                )}
            </View>
            {!hasCover && <Text style={styles.caption}>Bìa minh họa</Text>}
            {hasCover && !single && <Text style={styles.bookTitle} numberOfLines={2}>{book.name}</Text>}
        </View>
    );
}

export default function FeaturedBooks({ books, width, onSelect }: Props) {
    const catalog = books.data?.items;
    const items = Array.isArray(catalog) ? catalog.slice(0, maxBooks) : [];
    const invalid = books.isSuccess && (!Array.isArray(catalog) || items.some(book =>
        !book || typeof book.id !== "string" || typeof book.name !== "string" || !book.name.trim()
    ));
    const size = Math.max(94, Math.floor((width - 2 * (rowInset + coverGap)) / 3));
    const dimensions = { width: size, height: Math.round(size * 4 / 3) };
    return (
        <View>
            <Text accessibilityRole="header" style={styles.heading}>Khám phá sách</Text>
            {books.isPaused ? (
                <Text style={[styles.muted, styles.state]}>Mất kết nối. Đang chờ kết nối lại.</Text>
            ) : books.isError || invalid ? (
                <Action style={styles.state} label="Thử lại tải danh mục sách"
                    onPress={() => void books.refetch({ cancelRefetch: false })}>
                    <Text style={styles.muted}>{invalid ? "Dữ liệu danh mục không hợp lệ." : getApiErrorMessage(books.error)}</Text>
                    <Text style={styles.link}>Thử lại</Text>
                </Action>
            ) : books.isPending ? (
                <View style={[styles.row, styles.loading]}>{[0, 1, 2].map(key => <Skeleton key={key} style={dimensions} />)}</View>
            ) : !items.length ? (
                <Text style={[styles.muted, styles.state]}>Thư viện chưa có đầu sách nào.</Text>
            ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
                    {items.map((book, index) => {
                        return (
                            <Action key={book.id} label={book.name} onPress={() => onSelect(book)}
                                style={[styles.item, items.length === 1 && styles.single]}>
                                <BookCover book={book} panel={index % 3} size={size} single={items.length === 1} />
                                {items.length === 1 && (
                                    <View style={{ width: Math.max(100, width - size - 2 * rowInset - coverGap), gap: 6 }}>
                                        <Text style={styles.name} numberOfLines={3}>{book.name}</Text>
                                        {book.authors && <Text style={styles.muted} numberOfLines={2}>{book.authors}</Text>}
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
    heading: { ...sectionHeading, paddingLeft: contentInset },
    row: { flexDirection: "row", gap: coverGap, paddingHorizontal: rowInset, paddingTop: 12, paddingBottom: spacing.md },
    item: { flexDirection: "row", gap: coverGap, alignItems: "flex-start" },
    single: { alignItems: "center" },
    loading: { overflow: "hidden" },
    photo: { width: "100%", height: "100%", backgroundColor: palette.surfaceMuted },
    caption: { fontSize: 11, color: palette.textSecondary, textAlign: "center" },
    bookTitle: { fontSize: 13, color: palette.ink, fontWeight: "600" },
    cover: { overflow: "hidden", borderRadius: 3, backgroundColor: palette.primaryDark,
        boxShadow: "-3px 7px 10px rgba(55,38,15,0.29)" },
    art: { position: "absolute", height: "100%", width: "300%" },
    spine: { position: "absolute", height: "100%", width: 7, backgroundColor: "#151A142F",
        borderLeftWidth: 2, borderLeftColor: "#FFFFFF50", borderRightWidth: 1, borderRightColor: "#151A144D" },
    title: { fontFamily: serif, fontWeight: "bold", color: "#FFFBF1", marginTop: "14%", paddingHorizontal: "12%",
        textShadowColor: "#051915", textShadowRadius: 4, textShadowOffset: { width: 0, height: 1 } },
    lightCover: { marginTop: "33%", color: palette.ink, textShadowRadius: 0, textShadowColor: "transparent" },
    state: { padding: spacing.md, gap: spacing.sm },
    name: { fontSize: fontSize.md, fontWeight: "700", color: palette.ink },
    muted: { color: palette.textSecondary },
    link: { color: palette.teal, fontWeight: "600", fontSize: 13 },
});
