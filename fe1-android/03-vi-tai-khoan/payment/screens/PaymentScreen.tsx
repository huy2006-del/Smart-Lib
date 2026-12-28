import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import AppButton from "../../../src/shared/components/AppButton";
import { colors } from "../../../src/shared/theme";
import { IconCircle, methodName, money, Page, styles } from "../components/ui";
import type { Bill, Method } from "../types/payment";

const methods: { id: Method; note: string }[] = [
    { id: "VIETQR", note: "Quét bằng ứng dụng ngân hàng" },
    { id: "MOMO", note: "Thanh toán qua ví MoMo" },
];

export default function PaymentScreen({ bill, onBack, onContinue }: { bill: Bill; onBack: () => void; onContinue: (method: Method) => void }) {
    const [method, setMethod] = useState<Method>("VIETQR");

    return (
        <Page title="Thanh toán" onBack={onBack}>
            <View style={[styles.card, styles.center]}>
                <IconCircle icon={bill.kind === "PRINT" ? "print-outline" : "book-outline"} />
                <Text style={styles.bold}>{bill.title}</Text>
                <Text style={styles.muted}>{bill.detail}</Text>
                <Text style={styles.amount}>{money(bill.amount)}</Text>
                <Text style={styles.muted}>Mã #{bill.code}</Text>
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
                    <IconCircle icon={item.id === "VIETQR" ? "qr-code-outline" : "wallet-outline"} />
                    <View style={styles.flex}>
                        <Text style={styles.bold}>{methodName[item.id]}</Text>
                        <Text style={styles.muted}>{item.note}</Text>
                    </View>
                    <Ionicons name={method === item.id ? "radio-button-on" : "radio-button-off"} size={22} color={colors.primary} />
                </Pressable>
            ))}

            <View style={[styles.card, styles.between]}>
                <Text style={styles.bold}>Tổng thanh toán</Text>
                <Text style={styles.heading}>{money(bill.amount)}</Text>
            </View>
            <AppButton title="Tiếp tục thanh toán" onPress={() => onContinue(method)} />
        </Page>
    );
}
