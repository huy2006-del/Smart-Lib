import { StyleSheet, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { authColors, authRadius, authSpacing } from "../theme";

type Props = {
    value: string;
    size?: number;
};

/**
 * Hiển thị mã QR chuẩn quét được bằng react-native-qrcode-svg.
 * Chỉ render khi mã còn hiệu lực — không dùng component này cho mã đã hết hạn.
 */
export default function QrCodeMatrix({ value, size = 196 }: Props) {
    if (!value) {
        return null;
    }

    return (
        <View accessibilityLabel="Mã QR động thư viện" style={styles.frame}>
            <QRCode
                value={value}
                size={size}
                color={authColors.text}
                backgroundColor={authColors.surface}
                ecl="M"
                quietZone={10}
            />
        </View>
    );
}

const styles = StyleSheet.create({
    frame: {
        padding: authSpacing.sm,
        backgroundColor: authColors.surface,
        borderRadius: authRadius.lg,
        borderWidth: 1,
        borderColor: authColors.border,
        alignSelf: "center",
    },
});
