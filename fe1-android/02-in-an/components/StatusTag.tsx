import { StyleSheet, Text, View } from "react-native";
import { colors, fontSize, radius } from "../../src/shared/theme";
import type { PrintJobStatus } from "../types/printing";

type Props = {
    status: PrintJobStatus;
};

export default function StatusTag({ status }: Props) {
    let label: string = status;
    let bg = `${colors.textSecondary}18`;
    let fg = colors.textSecondary;

    switch (status) {
        case "HELD":
            label = "Chờ in";
            bg = `${colors.primary}18`;
            fg = colors.primary;
            break;
        case "AWAITING_PAYMENT":
            label = "Chờ thanh toán";
            bg = `${colors.accent}22`;
            fg = colors.accent;
            break;
        case "RELEASED":
            label = "Đã gửi máy";
            bg = `${colors.info}1A`;
            fg = colors.info;
            break;
        case "PRINTING":
            label = "Đang in";
            bg = `${colors.info}1A`;
            fg = colors.info;
            break;
        case "COMPLETED":
            label = "Đã in";
            bg = `${colors.success}1A`;
            fg = colors.success;
            break;
        case "PARTIAL":
            label = "In dở";
            bg = `${colors.error}18`;
            fg = colors.error;
            break;
        case "HOLD_FAILED":
            label = "Giữ tiền lỗi";
            bg = `${colors.error}18`;
            fg = colors.error;
            break;
        case "EXPIRED":
            label = "Hết hạn";
            break;
        case "CANCELLED":
            label = "Đã hủy";
            break;
        default:
            label = "Đang xử lý";
            bg = `${colors.primary}18`;
            fg = colors.primary;
            break;
    }

    return (
        <View style={[styles.tag, { backgroundColor: bg }]}>
            <Text style={[styles.text, { color: fg }]}>{label}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    tag: {
        paddingHorizontal: 11,
        paddingVertical: 5,
        borderRadius: radius.full,
        alignSelf: "flex-start",
    },
    text: {
        fontSize: fontSize.xs,
        fontWeight: "600",
    },
});
