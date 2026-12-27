import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import AppButton from "../../src/shared/components/AppButton";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import { getNotices, markRead } from "../services/notification";

export default function NotificationList() {
    const [open, setOpen] = useState(false);
    const queryClient = useQueryClient();
    const notices = useQuery({ queryKey: ["notices"], queryFn: getNotices });
    const read = useMutation({
        mutationFn: markRead,
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notices"] }),
    });

    if (notices.isPending) {
        return <ActivityIndicator color={colors.primary} />;
    }

    if (notices.isError) {
        return (
            <View style={styles.card}>
                <Text style={styles.body}>{notices.error.message}</Text>
                <AppButton title="Thử lại" onPress={() => notices.refetch()} />
            </View>
        );
    }

    const unread = notices.data.filter((item) => !item.read).length;

    return (
        <View style={styles.card}>
            <Pressable accessibilityRole="button" onPress={() => setOpen(!open)}>
                <Text style={styles.heading}>
                    Thông báo ({unread} chưa đọc) {open ? "▲" : "▼"}
                </Text>
            </Pressable>

            {open && notices.data.length === 0 && <Text style={styles.body}>Chưa có thông báo.</Text>}

            {open &&
                notices.data.map((item) => (
                    <Pressable
                        key={item.id}
                        accessibilityRole="button"
                        disabled={item.read || read.isPending}
                        onPress={() => read.mutate(item.id)}
                        style={[styles.item, !item.read && styles.unread]}
                    >
                        <Text style={styles.title}>{item.title}</Text>
                        <Text style={styles.body}>{item.body}</Text>
                    </Pressable>
                ))}
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        backgroundColor: colors.surface,
        borderRadius: radius.lg,
        borderWidth: 2,
        borderColor: colors.border,
        padding: spacing.md,
        gap: spacing.sm,
    },
    heading: { fontSize: fontSize.lg, fontWeight: "bold", color: colors.text },
    item: { padding: spacing.sm, borderRadius: radius.sm },
    unread: { backgroundColor: colors.primaryLight },
    title: { color: colors.text, fontWeight: "600" },
    body: { color: colors.textSecondary },
});
