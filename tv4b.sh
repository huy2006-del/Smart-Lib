#!/usr/bin/env bash
# Giao diện Ví theo thiết kế (TV4). Chạy ở thư mục gốc repo: bash tv4b.sh
set -e
test "$(git branch --show-current)" = "feat/fe1-payment" || { echo "Sai nhánh, cần feat/fe1-payment"; exit 1; }
cat > /tmp/tv4b.patch <<'TV4PATCH'
diff --git a/fe1-android/03-vi-tai-khoan/payment/components/palette.ts b/fe1-android/03-vi-tai-khoan/payment/components/palette.ts
new file mode 100644
index 0000000..bb4911c
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/components/palette.ts
@@ -0,0 +1,18 @@
+import { colors as shared } from "../../../src/shared/theme";
+
+// Màu riêng của màn Ví theo bản thiết kế. Muốn quay về theme chung thì xóa các dòng ghi đè.
+export const colors = {
+    ...shared,
+    primary: "#00695C",
+    primaryDark: "#004D43",
+    primaryLight: "#E0F2EE",
+    mint: "#2EE6B8",
+    background: "#F7FAF9",
+    border: "#E3ECE9",
+    text: "#0B2E2A",
+    cream: "#FFF4E0",
+    successBg: "#E3F7E8",
+    warningBg: "#FFF1D6",
+    errorBg: "#FDE8E8",
+    momo: "#A50064",
+};
diff --git a/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx b/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx
index e54f56d..6175663 100644
--- a/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx
@@ -4,8 +4,8 @@ import { SafeAreaView } from "react-native-safe-area-context";
 import Ionicons from "@expo/vector-icons/Ionicons";
 
 import { getApiErrorMessage } from "../../../src/shared/api/error";
-import AppButton from "../../../src/shared/components/AppButton";
-import { colors, fontSize, radius, spacing } from "../../../src/shared/theme";
+import { fontSize, radius, spacing } from "../../../src/shared/theme";
+import { colors } from "./palette";
 import type { Transaction, TxStatus } from "../types/payment";
 
 type IconName = ComponentProps<typeof Ionicons>["name"];
@@ -13,11 +13,11 @@ type IconName = ComponentProps<typeof Ionicons>["name"];
 export const money = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
 export const dateTime = (iso: string) => new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
 export const methodName = { VIETQR: "VietQR", MOMO: "MoMo" };
-export const statusInfo: Record<TxStatus, { label: string; color: string; icon: IconName }> = {
-    PENDING: { label: "Đang chờ", color: colors.warning, icon: "time-outline" },
-    SUCCESS: { label: "Thành công", color: colors.success, icon: "checkmark-circle-outline" },
-    FAILED: { label: "Thất bại", color: colors.error, icon: "close-circle-outline" },
-    EXPIRED: { label: "Hết hạn", color: colors.error, icon: "alert-circle-outline" },
+export const statusInfo: Record<TxStatus, { label: string; color: string; bg: string; icon: IconName }> = {
+    PENDING: { label: "Đang chờ", color: colors.warning, bg: colors.warningBg, icon: "time-outline" },
+    SUCCESS: { label: "Thành công", color: colors.success, bg: colors.successBg, icon: "checkmark-circle-outline" },
+    FAILED: { label: "Thất bại", color: colors.error, bg: colors.errorBg, icon: "close-circle-outline" },
+    EXPIRED: { label: "Hết hạn", color: colors.error, bg: colors.errorBg, icon: "alert-circle-outline" },
 };
 
 export function IconButton({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress: () => void; badge?: number }) {
@@ -38,10 +38,28 @@ export function Page({ title, onBack, right, children }: { title: string; onBack
                 {right}
             </View>
             <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
+
         </SafeAreaView>
     );
 }
 
+export function Button({ title, onPress, outline, loading, disabled }: { title: string; onPress: () => void; outline?: boolean; loading?: boolean; disabled?: boolean }) {
+    return (
+        <Pressable
+            accessibilityRole="button"
+            onPress={onPress}
+            disabled={disabled || loading}
+            style={({ pressed }) => [styles.button, outline && styles.outline, (pressed || disabled || loading) && { opacity: 0.6 }]}
+        >
+            {loading ? (
+                <ActivityIndicator color={outline ? colors.primary : colors.surface} />
+            ) : (
+                <Text style={[styles.buttonText, outline && { color: colors.primary }]}>{title}</Text>
+            )}
+        </Pressable>
+    );
+}
+
 export function IconCircle({ icon }: { icon: IconName }) {
     return (
         <View style={styles.circle}>
@@ -53,7 +71,7 @@ export function IconCircle({ icon }: { icon: IconName }) {
 export function StatusLabel({ status }: { status: TxStatus }) {
     const info = statusInfo[status];
     return (
-        <View style={styles.status}>
+        <View style={[styles.status, { backgroundColor: info.bg }]}>
             <Ionicons name={info.icon} size={14} color={info.color} />
             <Text style={{ color: info.color, fontSize: fontSize.xs }}>{info.label}</Text>
         </View>
@@ -69,7 +87,7 @@ export function TxRow({ tx }: { tx: Transaction }) {
                 <Text style={styles.muted}>{dateTime(tx.at)}, {methodName[tx.method]}</Text>
             </View>
             <View style={styles.end}>
-                <Text style={styles.bold}>{money(tx.amount)}</Text>
+                <Text style={styles.bold}>{tx.status === "SUCCESS" ? "-" : ""}{money(tx.amount)}</Text>
                 <StatusLabel status={tx.status} />
             </View>
         </View>
@@ -86,29 +104,32 @@ export function ErrorCard({ error, onRetry }: { error: unknown; onRetry: () => v
     return (
         <View style={styles.card}>
             <Text style={{ color: colors.error }}>{message}</Text>
-            <AppButton title="Thử lại" onPress={onRetry} />
+            <Button title="Thử lại" onPress={onRetry} />
         </View>
     );
 }
 
 export const styles = StyleSheet.create({
     page: { flex: 1, backgroundColor: colors.background },
-    header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, minHeight: 56 },
-    title: { flex: 1, fontSize: fontSize.xl, fontWeight: "bold", color: colors.primary },
-    content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
-    card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
-    row: { flexDirection: "row", alignItems: "center" },
+    header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, minHeight: 60, width: "100%", maxWidth: 480, alignSelf: "center" },
+    title: { flex: 1, fontSize: fontSize.xl, fontWeight: "800", color: colors.text },
+    content: { padding: spacing.md, gap: 12, paddingBottom: spacing.xl, width: "100%", maxWidth: 480, alignSelf: "center" },
+    card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm, shadowColor: "#0B2E2A", shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
+    row: { flexDirection: "row", alignItems: "center", gap: 12 },
     between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
     center: { alignItems: "center" },
-    end: { alignItems: "flex-end" },
+    end: { alignItems: "flex-end", gap: spacing.xs },
     flex: { flex: 1 },
-    heading: { fontSize: fontSize.md, fontWeight: "bold", color: colors.text },
-    bold: { color: colors.text, fontWeight: "600" },
+    heading: { fontSize: fontSize.lg, fontWeight: "800", color: colors.text },
+    bold: { color: colors.text, fontWeight: "700" },
     muted: { color: colors.textSecondary, fontSize: fontSize.sm },
-    amount: { fontSize: fontSize.hero, fontWeight: "bold", color: colors.primary },
-    link: { color: colors.primary, fontWeight: "600", textAlign: "center", padding: spacing.sm },
-    circle: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.primaryLight, alignItems: "center", justifyContent: "center" },
-    status: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
+    amount: { fontSize: fontSize.hero, fontWeight: "800", color: colors.primary },
+    link: { color: colors.primary, fontWeight: "700", textAlign: "center", padding: spacing.sm },
+    circle: { width: 48, height: 48, borderRadius: 14, backgroundColor: colors.primaryLight, alignItems: "center", justifyContent: "center" },
+    status: { flexDirection: "row", alignItems: "center", gap: spacing.xs, borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: 3 },
     iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
     badge: { position: "absolute", top: 2, right: 2, minWidth: 18, borderRadius: radius.full, overflow: "hidden", textAlign: "center", fontSize: fontSize.xs, color: colors.surface, backgroundColor: colors.error },
+    button: { minHeight: 52, borderRadius: 14, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.lg },
+    outline: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.primary },
+    buttonText: { color: colors.surface, fontSize: fontSize.md, fontWeight: "700" },
 });
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx
index f775a41..6d85e7a 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx
@@ -1,7 +1,8 @@
 import { useState } from "react";
 import { Pressable, Text, View } from "react-native";
 
-import { colors, radius, spacing } from "../../../src/shared/theme";
+import { radius, spacing } from "../../../src/shared/theme";
+import { colors } from "../components/palette";
 import { ErrorCard, Loading, Page, statusInfo, styles, TxRow } from "../components/ui";
 import { useHistory } from "../hooks/usePayment";
 import type { TxStatus } from "../types/payment";
@@ -37,7 +38,7 @@ export default function HistoryScreen({ onBack }: { onBack: () => void }) {
                     {rows.length === 0 && <Text style={styles.muted}>Không có giao dịch.</Text>}
                     {rows.map((tx, i) => (
                         <View key={tx.id} style={{ gap: spacing.sm }}>
-                            {(i === 0 || month(rows[i - 1].at) !== month(tx.at)) && <Text style={styles.heading}>{month(tx.at)}</Text>}
+                            {(i === 0 || month(rows[i - 1].at) !== month(tx.at)) && <Text style={[styles.bold, { backgroundColor: colors.primaryLight, borderRadius: radius.md, padding: 12 }]}>{month(tx.at)}</Text>}
                             <TxRow tx={tx} />
                         </View>
                     ))}
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx
index 708088f..74e3182 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx
@@ -1,6 +1,6 @@
 import { Pressable, Text, View } from "react-native";
 
-import { colors } from "../../../src/shared/theme";
+import { colors } from "../components/palette";
 import { dateTime, ErrorCard, IconCircle, Loading, Page, styles } from "../components/ui";
 import { useMarkRead, useNotices } from "../hooks/usePayment";
 
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx
index 396fff4..7fa5065 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx
@@ -2,9 +2,8 @@ import { useState } from "react";
 import { Pressable, Text, View } from "react-native";
 import Ionicons from "@expo/vector-icons/Ionicons";
 
-import AppButton from "../../../src/shared/components/AppButton";
-import { colors } from "../../../src/shared/theme";
-import { IconCircle, methodName, money, Page, styles } from "../components/ui";
+import { colors } from "../components/palette";
+import { Button, IconCircle, methodName, money, Page, styles } from "../components/ui";
 import type { Bill, Method } from "../types/payment";
 
 const methods: { id: Method; note: string }[] = [
@@ -17,12 +16,18 @@ export default function PaymentScreen({ bill, onBack, onContinue }: { bill: Bill
 
     return (
         <Page title="Thanh toán" onBack={onBack}>
-            <View style={[styles.card, styles.center]}>
-                <IconCircle icon={bill.kind === "PRINT" ? "print-outline" : "book-outline"} />
-                <Text style={styles.bold}>{bill.title}</Text>
-                <Text style={styles.muted}>{bill.detail}</Text>
-                <Text style={styles.amount}>{money(bill.amount)}</Text>
-                <Text style={styles.muted}>Mã #{bill.code}</Text>
+            {/* Vé thanh toán */}
+            <View style={[styles.card, { paddingVertical: 20 }]}>
+                <View style={styles.row}>
+                    <IconCircle icon={bill.kind === "PRINT" ? "print-outline" : "book-outline"} />
+                    <View style={styles.flex}>
+                        <Text style={styles.heading}>{bill.title}</Text>
+                        <Text style={styles.muted}>{bill.detail}</Text>
+                    </View>
+                </View>
+                <Text style={[styles.amount, { textAlign: "center", fontSize: 42 }]}>{money(bill.amount)}</Text>
+                <View style={{ borderTopWidth: 2, borderStyle: "dashed", borderColor: colors.border }} />
+                <Text style={[styles.muted, { textAlign: "center" }]}>Mã lệnh #{bill.code}</Text>
             </View>
 
             <Text style={styles.heading}>Chọn phương thức</Text>
@@ -34,7 +39,13 @@ export default function PaymentScreen({ bill, onBack, onContinue }: { bill: Bill
                     onPress={() => setMethod(item.id)}
                     style={[styles.card, styles.row, method === item.id && { borderColor: colors.primary, borderWidth: 2 }]}
                 >
-                    <IconCircle icon={item.id === "VIETQR" ? "qr-code-outline" : "wallet-outline"} />
+                    {item.id === "VIETQR" ? (
+                        <IconCircle icon="qr-code-outline" />
+                    ) : (
+                        <View style={[styles.circle, { backgroundColor: colors.momo }]}>
+                            <Text style={{ color: colors.surface, fontSize: 28, fontWeight: "800" }}>m</Text>
+                        </View>
+                    )}
                     <View style={styles.flex}>
                         <Text style={styles.bold}>{methodName[item.id]}</Text>
                         <Text style={styles.muted}>{item.note}</Text>
@@ -43,11 +54,11 @@ export default function PaymentScreen({ bill, onBack, onContinue }: { bill: Bill
                 </Pressable>
             ))}
 
-            <View style={[styles.card, styles.between]}>
+            <View style={[styles.card, styles.between, { backgroundColor: colors.cream, borderColor: colors.cream }]}>
                 <Text style={styles.bold}>Tổng thanh toán</Text>
                 <Text style={styles.heading}>{money(bill.amount)}</Text>
             </View>
-            <AppButton title="Tiếp tục thanh toán" onPress={() => onContinue(method)} />
+            <Button title="Tiếp tục thanh toán" onPress={() => onContinue(method)} />
         </Page>
     );
 }
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx
index 72753c4..7104cb8 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx
@@ -3,16 +3,24 @@ import { Linking, Pressable, Text, View } from "react-native";
 import QRCode from "react-native-qrcode-svg";
 import { useMutation, useQuery } from "@tanstack/react-query";
 
-import AppButton from "../../../src/shared/components/AppButton";
 import { env } from "../../../src/shared/config/env";
-import { colors } from "../../../src/shared/theme";
-import { ErrorCard, Loading, methodName, money, Page, styles } from "../components/ui";
+import Ionicons from "@expo/vector-icons/Ionicons";
+
+import { colors } from "../components/palette";
+import { Button, ErrorCard, Loading, methodName, money, Page, styles } from "../components/ui";
 import { useRefreshPayment } from "../hooks/usePayment";
 import { checkPaid, expirePayment, finishMockPayment, startPayment } from "../services/payment.service";
 import type { Bill, Method, TxStatus } from "../types/payment";
 
 type Props = { bill: Bill; method: Method; onBack: () => void; onDone: (status: TxStatus) => void };
 
+const corners = [
+    { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 },
+    { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 },
+    { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 },
+    { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 },
+];
+
 export default function QrScreen({ bill, method, onBack, onDone }: Props) {
     const refresh = useRefreshPayment();
     const [now, setNow] = useState(() => Date.now());
@@ -63,28 +71,41 @@ export default function QrScreen({ bill, method, onBack, onDone }: Props) {
                 <ErrorCard error={payment.error} onRetry={payment.refetch} />
             ) : (
                 <>
-                    <View style={[styles.card, styles.center]}>
-                        <Text style={{ color: colors.warning, fontWeight: "600" }}>Đang chờ thanh toán</Text>
-                        <Text style={styles.amount}>{money(bill.amount)}</Text>
-                        <Text style={styles.muted}>{methodName[method]}, #{bill.code}</Text>
-                        {info.qr_content ? <QRCode value={info.qr_content} size={200} quietZone={8} /> : null}
-                        {env.dataMode === "mock" && <Text style={styles.muted}>QR mẫu, không dùng để chuyển tiền</Text>}
-                        <Text style={styles.bold}>Mã hết hạn sau {clock}</Text>
+                    <View style={[styles.card, styles.center, { paddingVertical: 20, gap: 12 }]}>
+                        <View style={[styles.status, { backgroundColor: colors.warningBg, paddingHorizontal: 14, paddingVertical: 8 }]}>
+                            <Ionicons name="time-outline" size={18} color={colors.warning} />
+                            <Text style={{ color: colors.warning, fontWeight: "700" }}>Đang chờ thanh toán</Text>
+                        </View>
+                        <Text style={[styles.amount, { fontSize: 40 }]}>{money(bill.amount)}</Text>
+                        <Text style={styles.muted}>{methodName[method]} · #{bill.code}</Text>
+                        {info.qr_content ? (
+                            <View style={{ padding: 14 }}>
+                                {corners.map((corner, i) => (
+                                    <View key={i} style={[{ position: "absolute", width: 30, height: 30, borderColor: colors.primary }, corner]} />
+                                ))}
+                                <QRCode value={info.qr_content} size={200} quietZone={6} />
+                            </View>
+                        ) : null}
+                        {env.dataMode === "mock" && <Text style={[styles.status, styles.muted, { backgroundColor: colors.border }]}>QR mẫu, không dùng để chuyển tiền</Text>}
+                        <View style={[styles.status, { backgroundColor: colors.cream, paddingHorizontal: 16, paddingVertical: 10 }]}>
+                            <Text style={{ color: colors.accent, fontWeight: "700" }}>Mã hết hạn sau {clock}</Text>
+                        </View>
+                        <Text style={styles.muted}>{method === "VIETQR" ? "Mở ứng dụng ngân hàng để quét mã" : "Mở ví MoMo để quét mã"}</Text>
                     </View>
                     {check.isError && <ErrorCard error={check.error} onRetry={() => check.mutate()} />}
-                    {url && <AppButton title="Mở trang thanh toán" onPress={() => Linking.openURL(url)} />}
-                    {env.dataMode === "api" ? (
-                        <AppButton title="Kiểm tra trạng thái" loading={check.isPending} onPress={() => check.mutate()} />
-                    ) : (
-                        <>
-                            <AppButton title="Giả lập thành công" loading={simulate.isPending} onPress={() => simulate.mutate("SUCCESS")} />
-                            <AppButton title="Giả lập thất bại" disabled={simulate.isPending} onPress={() => simulate.mutate("FAILED")} />
-                            <AppButton title="Giả lập hết hạn" disabled={simulate.isPending} onPress={expire} />
-                        </>
-                    )}
+                    {url && <Button title="Mở trang thanh toán" onPress={() => Linking.openURL(url)} />}
+                    <Button title="Kiểm tra trạng thái" outline loading={check.isPending} onPress={() => check.mutate()} />
                     <Pressable accessibilityRole="button" onPress={onBack}>
-                        <Text style={styles.link}>Đổi phương thức</Text>
+                        <Text style={styles.link}>Hủy thanh toán</Text>
                     </Pressable>
+                    {env.dataMode === "mock" && (
+                        <View style={[styles.card, { borderStyle: "dashed" }]}>
+                            <Text style={styles.muted}>Chỉ để test (mock)</Text>
+                            <Button title="Giả lập thành công" loading={simulate.isPending} onPress={() => simulate.mutate("SUCCESS")} />
+                            <Button title="Giả lập thất bại" outline disabled={simulate.isPending} onPress={() => simulate.mutate("FAILED")} />
+                            <Button title="Giả lập hết hạn" outline disabled={simulate.isPending} onPress={expire} />
+                        </View>
+                    )}
                 </>
             )}
         </Page>
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/ResultScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/ResultScreen.tsx
index bb72cc8..8af537a 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/ResultScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/ResultScreen.tsx
@@ -1,8 +1,7 @@
 import { Pressable, Text, View } from "react-native";
 import Ionicons from "@expo/vector-icons/Ionicons";
 
-import AppButton from "../../../src/shared/components/AppButton";
-import { money, Page, statusInfo, styles } from "../components/ui";
+import { Button, money, Page, statusInfo, styles } from "../components/ui";
 import type { Bill, TxStatus } from "../types/payment";
 
 type Props = { bill: Bill; status: TxStatus; onHome: () => void; onRetry: () => void; onHistory: () => void };
@@ -20,8 +19,8 @@ export default function ResultScreen({ bill, status, onHome, onRetry, onHistory
                 <Text style={styles.muted}>{bill.title}, #{bill.code}</Text>
                 {ok && bill.kind === "PRINT" && <Text style={styles.muted}>Lệnh in đã sẵn sàng để nhả tại máy.</Text>}
             </View>
-            {!ok && <AppButton title={status === "EXPIRED" ? "Tạo mã mới" : "Thử lại"} onPress={onRetry} />}
-            <AppButton title="Về trang Ví" onPress={onHome} />
+            {!ok && <Button title={status === "EXPIRED" ? "Tạo mã mới" : "Thử lại"} onPress={onRetry} />}
+            <Button outline={!ok} title="Về trang Ví" onPress={onHome} />
             <Pressable accessibilityRole="button" onPress={onHistory}>
                 <Text style={styles.link}>Xem lịch sử giao dịch</Text>
             </Pressable>
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx
index a4e7ff1..82cb243 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx
@@ -1,7 +1,11 @@
 import { Pressable, Text, View } from "react-native";
 
 import { useFreeQuota } from "../../../02-in-an/hooks/usePrinting";
-import { colors, radius, spacing } from "../../../src/shared/theme";
+import { useRouter } from "expo-router";
+import Ionicons from "@expo/vector-icons/Ionicons";
+
+import { radius, spacing } from "../../../src/shared/theme";
+import { colors } from "../components/palette";
 import { ErrorCard, IconButton, IconCircle, Loading, money, Page, styles, TxRow } from "../components/ui";
 import { useBills, useHistory, useNotices } from "../hooks/usePayment";
 import type { Bill } from "../types/payment";
@@ -9,6 +13,7 @@ import type { Bill } from "../types/payment";
 type Props = { onPay: (bill: Bill) => void; onHistory: () => void; onNotices: () => void };
 
 export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props) {
+    const router = useRouter();
     const quota = useFreeQuota();
     const bills = useBills();
     const history = useHistory();
@@ -20,7 +25,7 @@ export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props)
 
     return (
         <Page
-            title="Ví"
+            title="Smart-Lib UTH"
             right={
                 <>
                     <IconButton icon="notifications-outline" label="Thông báo" badge={unread} onPress={onNotices} />
@@ -29,22 +34,38 @@ export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props)
             }
         >
             {quota.isPending ? <Loading /> : quota.isError ? <ErrorCard error={quota.error} onRetry={quota.refetch} /> : (
-                <View style={[styles.card, { backgroundColor: colors.primary }]}>
-                    <Text style={white}>Tờ in miễn phí còn lại</Text>
-                    <Text style={[styles.amount, white]}>{quota.data.remaining} / {quota.data.granted} tờ</Text>
-                    <View style={{ height: 8, borderRadius: radius.full, backgroundColor: colors.primaryDark }}>
-                        <View style={{ height: 8, borderRadius: radius.full, width: `${percent}%`, backgroundColor: colors.primaryLight }} />
+                <View style={{ borderRadius: radius.xl, backgroundColor: colors.primary, padding: spacing.md, gap: spacing.sm, overflow: "hidden" }}>
+                    <View style={{ position: "absolute", right: -50, bottom: -70, width: 220, height: 140, borderRadius: radius.full, backgroundColor: colors.primaryDark }} />
+                    <View style={{ position: "absolute", right: 20, top: 16, opacity: 0.35 }}>
+                        <Ionicons name="library" size={72} color={colors.surface} />
+                    </View>
+                    <Text style={[white, { fontWeight: "700" }]}>Tờ in miễn phí còn lại</Text>
+                    <Text style={[styles.amount, white]}>{quota.data.remaining} <Text style={{ fontSize: 20 }}>/ {quota.data.granted} tờ</Text></Text>
+                    <View style={styles.row}>
+                        <View style={[styles.flex, { height: 10, borderRadius: radius.full, backgroundColor: "rgba(255,255,255,0.28)" }]}>
+                            <View style={{ height: 10, borderRadius: radius.full, width: `${percent}%`, backgroundColor: colors.mint }} />
+                        </View>
+                        <Text style={[white, { fontWeight: "700" }]}>{percent}%</Text>
                     </View>
-                    <Text style={white}>Đã dùng {quota.data.used}, đang giữ {quota.data.held}</Text>
+                    <Text style={white}>Đã dùng {quota.data.used} · Đang giữ {quota.data.held}</Text>
                 </View>
             )}
 
             {bills.isPending ? <Loading /> : bills.isError ? <ErrorCard error={bills.error} onRetry={bills.refetch} /> : (
                 <>
-                    <View style={[styles.card, styles.between]}>
-                        <Text style={styles.heading}>Cần thanh toán</Text>
-                        <Text style={[styles.heading, { color: colors.accent }]}>{money(total)}</Text>
-                    </View>
+                    <Pressable
+                        accessibilityRole="button"
+                        disabled={!bills.data.length}
+                        onPress={() => onPay(bills.data[0])}
+                        style={[styles.card, styles.row, { backgroundColor: colors.cream, borderColor: colors.cream }]}
+                    >
+                        <Ionicons name="cash-outline" size={34} color={colors.accent} />
+                        <View style={styles.flex}>
+                            <Text style={styles.bold}>Cần thanh toán</Text>
+                            <Text style={[styles.heading, { fontSize: 24 }]}>{money(total)}</Text>
+                        </View>
+                        <Ionicons name="chevron-forward" size={22} color={colors.text} />
+                    </Pressable>
                     {bills.data.length === 0 && <Text style={styles.muted}>Bạn không còn khoản nào cần trả.</Text>}
                     {bills.data.map((bill) => (
                         <View key={bill.id} style={[styles.card, styles.row]}>
@@ -54,7 +75,7 @@ export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props)
                                 <Text style={styles.muted} numberOfLines={1}>{bill.detail}</Text>
                                 <Text style={styles.bold}>{money(bill.amount)}</Text>
                             </View>
-                            <Pressable accessibilityRole="button" onPress={() => onPay(bill)} style={{ borderWidth: 1, borderColor: colors.primary, borderRadius: radius.full, paddingHorizontal: spacing.md }}>
+                            <Pressable accessibilityRole="button" onPress={() => onPay(bill)} style={{ borderWidth: 1.5, borderColor: colors.primary, borderRadius: radius.full, paddingHorizontal: 12 }}>
                                 <Text style={styles.link}>Thanh toán</Text>
                             </Pressable>
                         </View>
@@ -69,6 +90,15 @@ export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props)
                 </Pressable>
             </View>
             {history.isError ? <ErrorCard error={history.error} onRetry={history.refetch} /> : history.data?.slice(0, 3).map((tx) => <TxRow key={tx.id} tx={tx} />)}
+
+            <Pressable
+                accessibilityRole="button"
+                accessibilityLabel="Mở trợ lý AI"
+                onPress={() => router.push("/assistant")}
+                style={{ alignSelf: "flex-end", width: 56, height: 56, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" }}
+            >
+                <Ionicons name="chatbubble-ellipses" size={28} color={colors.surface} />
+            </Pressable>
         </Page>
     );
 }
TV4PATCH
git apply --index /tmp/tv4b.patch
(cd fe1-android && { [ -d node_modules ] || npm ci; } && npx tsc --noEmit)
git rm -q tv4b.sh
git commit -qm "feat(payment): giao diện Ví theo thiết kế"
git push -q
echo "XONG: đã đẩy lên GitHub"
