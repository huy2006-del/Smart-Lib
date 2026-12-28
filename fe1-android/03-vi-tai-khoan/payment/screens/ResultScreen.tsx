import { Pressable, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import AppButton from "../../../src/shared/components/AppButton";
import { money, Page, statusInfo, styles } from "../components/ui";
import type { Bill, TxStatus } from "../types/payment";

type Props = { bill: Bill; status: TxStatus; onHome: () => void; onRetry: () => void; onHistory: () => void };

export default function ResultScreen({ bill, status, onHome, onRetry, onHistory }: Props) {
    const ok = status === "SUCCESS";
    const title = ok ? "Đã thanh toán" : status === "EXPIRED" ? "Mã đã hết hạn" : "Thanh toán thất bại";

    return (
        <Page title="Kết quả">
            <View style={[styles.card, styles.center]}>
                <Ionicons name={statusInfo[status].icon} size={88} color={statusInfo[status].color} />
                <Text style={styles.heading}>{title}</Text>
                <Text style={styles.amount}>{money(bill.amount)}</Text>
                <Text style={styles.muted}>{bill.title}, #{bill.code}</Text>
                {ok && bill.kind === "PRINT" && <Text style={styles.muted}>Lệnh in đã sẵn sàng để nhả tại máy.</Text>}
            </View>
            {!ok && <AppButton title={status === "EXPIRED" ? "Tạo mã mới" : "Thử lại"} onPress={onRetry} />}
            <AppButton title="Về trang Ví" onPress={onHome} />
            <Pressable accessibilityRole="button" onPress={onHistory}>
                <Text style={styles.link}>Xem lịch sử giao dịch</Text>
            </Pressable>
        </Page>
    );
}
