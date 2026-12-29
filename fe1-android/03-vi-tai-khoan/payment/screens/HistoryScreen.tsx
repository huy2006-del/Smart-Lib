import { useState } from "react";
import { Pressable, Text, View } from "react-native";

import { radius, spacing } from "../../../src/shared/theme";
import { colors } from "../../../src/shared/theme";
import { ErrorCard, Loading, Page, statusInfo, styles, TxRow } from "../components/ui";
import { useHistory } from "../hooks/usePayment";
import type { TxStatus } from "../types/payment";

const filters: (TxStatus | "ALL")[] = ["ALL", "SUCCESS", "PENDING", "FAILED", "EXPIRED"];

export default function HistoryScreen({ onBack }: { onBack: () => void }) {
    const [filter, setFilter] = useState<TxStatus | "ALL">("ALL");
    const history = useHistory();
    const rows = history.data?.filter((tx) => filter === "ALL" || tx.status === filter) ?? [];
    const month = (iso: string) => `Tháng ${new Date(iso).getMonth() + 1}/${new Date(iso).getFullYear()}`;

    return (
        <Page title="Lịch sử giao dịch" onBack={onBack}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
                {filters.map((item) => (
                    <Pressable
                        key={item}
                        accessibilityRole="button"
                        accessibilityState={{ selected: filter === item }}
                        onPress={() => setFilter(item)}
                        style={{ borderRadius: radius.full, borderWidth: 1, borderColor: colors.primary, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: filter === item ? colors.primary : colors.surface }}
                    >
                        <Text style={{ color: filter === item ? colors.surface : colors.primary }}>
                            {item === "ALL" ? "Tất cả" : statusInfo[item].label}
                        </Text>
                    </Pressable>
                ))}
            </View>

            {history.isPending ? <Loading /> : history.isError ? <ErrorCard error={history.error} onRetry={history.refetch} /> : (
                <>
                    {rows.length === 0 && <Text style={styles.muted}>Không có giao dịch.</Text>}
                    {rows.map((tx, i) => (
                        <View key={tx.id} style={{ gap: spacing.sm }}>
                            {(i === 0 || month(rows[i - 1].at) !== month(tx.at)) && <Text style={[styles.bold, { backgroundColor: colors.primaryLight, borderRadius: radius.md, padding: 12 }]}>{month(tx.at)}</Text>}
                            <TxRow tx={tx} />
                        </View>
                    ))}
                </>
            )}
        </Page>
    );
}
