import { StyleSheet, Text, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
import type { PrintJobStatus } from "../types/printing";

type Props = {
    status: PrintJobStatus;
};

export default function StatusTag({ status }: Props) {
    let label: string = status;
    let bg = "#EEF0F3";
    let fg = colors.textSecondary;
    let icon: "time-outline" | "checkmark-circle-outline" | "alert-circle-outline" | "card-outline" | "print-outline" | "close-circle-outline" =
        "time-outline";

    switch (status) {
        case "AWAITING_PAYMENT":
            label = "Chờ thanh toán";
            bg = "#FEF6EA";
            fg = colors.accent;
            icon = "card-outline";
            break;
        case "HELD":
            label = "Chờ nhả lệnh";
            bg = "#FEF3C7";
            fg = colors.warning;
            icon = "time-outline";
            break;
        case "RELEASED":
        case "PRINTING":
            label = status === "RELEASED" ? "Đã gửi máy" : "Đang in";
            bg = "#E8EEFD";
            fg = colors.info;
            icon = "print-outline";
            break;
        case "COMPLETED":
            label = "Đã in xong";
            bg = "#E7F5EC";
            fg = colors.success;
            icon = "checkmark-circle-outline";
            break;
        case "PARTIAL":
            label = "In dở · hoàn tiền";
            bg = "#FDECEC";
            fg = colors.error;
            icon = "alert-circle-outline";
            break;
        case "HOLD_FAILED":
            label = "Giữ tiền lỗi";
            bg = "#FDECEC";
            fg = colors.error;
            icon = "alert-circle-outline";
            break;
        case "EXPIRED":
            label = "Hết hạn";
            icon = "close-circle-outline";
            break;
        case "CANCELLED":
            label = "Đã hủy";
            icon = "close-circle-outline";
            break;
        default:
            label = "Đang xử lý";
            break;
    }

    return (
        <View style={[styles.tag, { backgroundColor: bg }]}>
            <Ionicons name={icon} size={13} color={fg} />
            <Text style={[styles.text, { color: fg }]}>{label}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    tag: {
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        paddingHorizontal: spacing.sm,
        paddingVertical: 4,
        borderRadius: radius.full,
        alignSelf: "flex-start",
    },
    text: {
        fontSize: fontSize.xs,
        fontWeight: "600",
    },
});
