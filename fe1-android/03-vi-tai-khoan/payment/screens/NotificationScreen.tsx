import { Pressable, Text, View } from "react-native";

import { colors } from "../../../src/shared/theme";
import { dateTime, ErrorCard, IconCircle, Loading, Page, styles } from "../components/ui";
import { useMarkRead, useNotices } from "../hooks/usePayment";

export default function NotificationScreen({ onBack }: { onBack: () => void }) {
    const notices = useNotices();
    const read = useMarkRead();

    return (
        <Page title="Thông báo" onBack={onBack}>
            {notices.isPending ? <Loading /> : notices.isError ? <ErrorCard error={notices.error} onRetry={notices.refetch} /> : (
                <>
                    {notices.data.length === 0 && <Text style={styles.muted}>Chưa có thông báo.</Text>}
                    {notices.data.map((item) => (
                        <Pressable
                            key={item.id}
                            accessibilityRole="button"
                            disabled={item.read || read.isPending}
                            onPress={() => read.mutate(item.id)}
                            style={[styles.card, styles.row, !item.read && { backgroundColor: colors.primaryLight }]}
                        >
                            <IconCircle icon="notifications-outline" />
                            <View style={styles.flex}>
                                <Text style={styles.bold}>{item.title}</Text>
                                <Text style={styles.muted}>{item.body}</Text>
                                <Text style={styles.muted}>{dateTime(item.at)}</Text>
                            </View>
                        </Pressable>
                    ))}
                </>
            )}
        </Page>
    );
}
