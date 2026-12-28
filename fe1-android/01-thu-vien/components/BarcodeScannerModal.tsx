import { Ionicons } from "@expo/vector-icons";
import React, { useEffect, useRef, useState } from "react";
import {
    Modal,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
} from "react-native";
import { colors, fontSize, radius, spacing } from "../../src/shared/theme";

const h = React.createElement;

interface BarcodeScannerModalProps {
  visible: boolean;
  mode: "borrow" | "return";
  expectedBarcode?: string;
  isSubmitting: boolean;
  onClose: () => void;
  onConfirmCode: (barcode: string) => void;
}

export function BarcodeScannerModal({
  visible,
  mode,
  expectedBarcode,
  isSubmitting,
  onClose,
  onConfirmCode,
}: BarcodeScannerModalProps) {
  const [manualCode, setManualCode] = useState(expectedBarcode ?? "UTH-LIB-009911");
  const scanLockRef = useRef(false);

  useEffect(() => {
    if (visible) {
      scanLockRef.current = false;
      setManualCode(expectedBarcode ?? "UTH-LIB-009911");
    }
  }, [visible, expectedBarcode]);

  const handleConfirm = () => {
    const code = manualCode.trim();
    if (!code || scanLockRef.current || isSubmitting) return;
    scanLockRef.current = true;
    onConfirmCode(code);
    setTimeout(() => {
      scanLockRef.current = false;
    }, 2000);
  };

  return h(
    Modal,
    {
      visible,
      transparent: true,
      animationType: "slide",
      onRequestClose: onClose,
    },
    h(
      View,
      { style: styles.overlay },
      h(
        View,
        { style: styles.sheet },
        h(
          View,
          { style: styles.header },
          h(
            Text,
            { style: styles.title },
            mode === "borrow" ? "Quét mã vạch mượn sách" : "Quét mã vạch trả sách"
          ),
          h(
            Pressable,
            { onPress: onClose, style: styles.closeBtn },
            h(Ionicons, { name: "close", size: 22, color: colors.text })
          )
        ),
        h(
          View,
          { style: styles.fallbackBox },
          h(Ionicons, { name: "barcode-outline", size: 42, color: colors.primary }),
          h(
            Text,
            { style: styles.fallbackTitle },
            Platform.OS === "web"
              ? "Quét / Nhập mã bản sách (Web Mock)"
              : "Khung quét mã vạch (Chờ duyệt expo-camera)"
          ),
          h(
            Text,
            { style: styles.fallbackSub },
            "Nhập mã bản sách (Barcode) sau bìa sách bên dưới để xác nhận:"
          )
        ),
        h(
          View,
          { style: styles.manualSection },
          h(Text, { style: styles.inputLabel }, "Mã bản sách (Barcode)"),
          h(TextInput, {
            style: styles.input,
            value: manualCode,
            onChangeText: setManualCode,
            placeholder: "Ví dụ: UTH-LIB-000812",
            autoCapitalize: "characters",
          }),
          h(
            View,
            { style: styles.btnRow },
            h(
              Pressable,
              { style: styles.cancelBtn, onPress: onClose },
              h(Text, { style: styles.cancelBtnText }, "Hủy")
            ),
            h(
              Pressable,
              {
                style: [styles.confirmBtn, isSubmitting && styles.btnDisabled],
                disabled: isSubmitting || !manualCode.trim(),
                onPress: handleConfirm,
              },
              h(
                Text,
                { style: styles.confirmBtnText },
                isSubmitting
                  ? "Đang xử lý..."
                  : mode === "borrow"
                  ? "Xác nhận mượn"
                  : "Xác nhận trả"
              )
            )
          )
        )
      )
    )
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  title: { fontSize: fontSize.lg, fontWeight: "700", color: colors.text },
  closeBtn: { padding: 4 },
  fallbackBox: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: "center",
    gap: 6,
  },
  fallbackTitle: { fontSize: fontSize.sm, fontWeight: "700", color: colors.text },
  fallbackSub: { fontSize: fontSize.xs, color: colors.textSecondary, textAlign: "center" },
  manualSection: { gap: spacing.xs },
  inputLabel: { fontSize: fontSize.xs, fontWeight: "600", color: colors.textSecondary },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    height: 44,
    fontSize: fontSize.sm,
    color: colors.text,
  },
  btnRow: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
  cancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  cancelBtnText: { fontSize: fontSize.sm, fontWeight: "600", color: colors.text },
  confirmBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
    alignItems: "center",
  },
  confirmBtnText: { fontSize: fontSize.sm, fontWeight: "700", color: "#FFFFFF" },
  btnDisabled: { opacity: 0.5 },
});
