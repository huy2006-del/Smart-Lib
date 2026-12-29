import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors } from "../../../src/shared/theme";
import { Button, IconCircle, methodName, money, Page, styles } from "../components/ui";
import type { Bill, Method } from "../types/payment";

const methods: { id: Method; note: string }[] = [
    { id: "VIETQR", note: "Quét bằng ứng dụng ngân hàng" },
    { id: "MOMO", note: "Thanh toán qua ví MoMo" },
];

export default function PaymentScreen({ bill, onBack, onContinue }: { bill: Bill; onBack: () => void; onContinue: (method: Method) => void }) {
    const [method, setMethod] = useState<Method>("VIETQR");

    return (
        <Page title="Thanh toán" onBack={onBack}>
            {/* Vé thanh toán */}
            <View style={[styles.card, { paddingVertical: 20 }]}>
                <View style={styles.row}>
                    <IconCircle icon={bill.kind === "PRINT" ? "print-outline" : "book-outline"} />
                    <View style={styles.flex}>
                        <Text style={styles.heading}>{bill.title}</Text>
                        <Text style={styles.muted}>{bill.detail}</Text>
                    </View>
                </View>
                <Text style={[styles.amount, { textAlign: "center", fontSize: 42 }]}>{money(bill.amount)}</Text>
                <View style={{ borderTopWidth: 2, borderStyle: "dashed", borderColor: colors.border }} />
                <Text style={[styles.muted, { textAlign: "center" }]}>Mã lệnh #{bill.code}</Text>
            </View>

            <Text style={styles.heading}>Chọn phương thức</Text>
            {methods.map((item) => (
                <Pressable
                    key={item.id}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: method === item.id }}
                    onPress={() => setMethod(item.id)}
                    style={[styles.card, styles.row, method === item.id && { borderColor: colors.primary, borderWidth: 2 }]}
                >
                    {item.id === "VIETQR" ? (
                        <IconCircle icon="qr-code-outline" />
                    ) : (
                        <View style={[styles.circle, { backgroundColor: colors.accent }]}>
                            <Text style={{ color: colors.surface, fontSize: 28, fontWeight: "800" }}>m</Text>
                        </View>
                    )}
                    <View style={styles.flex}>
                        <Text style={styles.bold}>{methodName[item.id]}</Text>
                        <Text style={styles.muted}>{item.note}</Text>
                    </View>
                    <Ionicons name={method === item.id ? "radio-button-on" : "radio-button-off"} size={22} color={colors.primary} />
                </Pressable>
            ))}

            <View style={[styles.card, styles.between, { backgroundColor: colors.surfaceSecondary, borderColor: colors.surfaceSecondary }]}>
                <Text style={styles.bold}>Tổng thanh toán</Text>
                <Text style={styles.heading}>{money(bill.amount)}</Text>
            </View>
            <Button title="Tiếp tục thanh toán" onPress={() => onContinue(method)} />
        </Page>
    );
}
