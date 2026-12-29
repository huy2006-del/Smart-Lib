#!/usr/bin/env bash
# Sửa theo nhận xét review (TV4). Chạy ở thư mục gốc repo: bash tv4c.sh
set -e
test "$(git branch --show-current)" = "feat/fe1-payment" || { echo "Sai nhánh, cần feat/fe1-payment"; exit 1; }
cat > /tmp/tv4c.patch <<'TV4PATCH'
diff --git a/fe1-android/03-vi-tai-khoan/payment/components/palette.ts b/fe1-android/03-vi-tai-khoan/payment/components/palette.ts
deleted file mode 100644
index bb4911c..0000000
--- a/fe1-android/03-vi-tai-khoan/payment/components/palette.ts
+++ /dev/null
@@ -1,18 +0,0 @@
-import { colors as shared } from "../../../src/shared/theme";
-
-// Màu riêng của màn Ví theo bản thiết kế. Muốn quay về theme chung thì xóa các dòng ghi đè.
-export const colors = {
-    ...shared,
-    primary: "#00695C",
-    primaryDark: "#004D43",
-    primaryLight: "#E0F2EE",
-    mint: "#2EE6B8",
-    background: "#F7FAF9",
-    border: "#E3ECE9",
-    text: "#0B2E2A",
-    cream: "#FFF4E0",
-    successBg: "#E3F7E8",
-    warningBg: "#FFF1D6",
-    errorBg: "#FDE8E8",
-    momo: "#A50064",
-};
diff --git a/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx b/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx
index 6175663..429cb08 100644
--- a/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx
@@ -4,8 +4,9 @@ import { SafeAreaView } from "react-native-safe-area-context";
 import Ionicons from "@expo/vector-icons/Ionicons";
 
 import { getApiErrorMessage } from "../../../src/shared/api/error";
+import AppButton from "../../../src/shared/components/AppButton";
 import { fontSize, radius, spacing } from "../../../src/shared/theme";
-import { colors } from "./palette";
+import { colors } from "../../../src/shared/theme";
 import type { Transaction, TxStatus } from "../types/payment";
 
 type IconName = ComponentProps<typeof Ionicons>["name"];
@@ -14,10 +15,10 @@ export const money = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
 export const dateTime = (iso: string) => new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
 export const methodName = { VIETQR: "VietQR", MOMO: "MoMo" };
 export const statusInfo: Record<TxStatus, { label: string; color: string; bg: string; icon: IconName }> = {
-    PENDING: { label: "Đang chờ", color: colors.warning, bg: colors.warningBg, icon: "time-outline" },
-    SUCCESS: { label: "Thành công", color: colors.success, bg: colors.successBg, icon: "checkmark-circle-outline" },
-    FAILED: { label: "Thất bại", color: colors.error, bg: colors.errorBg, icon: "close-circle-outline" },
-    EXPIRED: { label: "Hết hạn", color: colors.error, bg: colors.errorBg, icon: "alert-circle-outline" },
+    PENDING: { label: "Đang chờ", color: colors.warning, bg: colors.surfaceSecondary, icon: "time-outline" },
+    SUCCESS: { label: "Thành công", color: colors.success, bg: colors.surfaceSecondary, icon: "checkmark-circle-outline" },
+    FAILED: { label: "Thất bại", color: colors.error, bg: colors.surfaceSecondary, icon: "close-circle-outline" },
+    EXPIRED: { label: "Hết hạn", color: colors.error, bg: colors.surfaceSecondary, icon: "alert-circle-outline" },
 };
 
 export function IconButton({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress: () => void; badge?: number }) {
@@ -44,6 +45,10 @@ export function Page({ title, onBack, right, children }: { title: string; onBack
 }
 
 export function Button({ title, onPress, outline, loading, disabled }: { title: string; onPress: () => void; outline?: boolean; loading?: boolean; disabled?: boolean }) {
+    if (!outline) {
+        return <AppButton title={title} onPress={onPress} loading={loading} disabled={disabled} />;
+    }
+
     return (
         <Pressable
             accessibilityRole="button"
@@ -114,7 +119,7 @@ export const styles = StyleSheet.create({
     header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, minHeight: 60, width: "100%", maxWidth: 480, alignSelf: "center" },
     title: { flex: 1, fontSize: fontSize.xl, fontWeight: "800", color: colors.text },
     content: { padding: spacing.md, gap: 12, paddingBottom: spacing.xl, width: "100%", maxWidth: 480, alignSelf: "center" },
-    card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm, shadowColor: "#0B2E2A", shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
+    card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm, shadowColor: "#0F172A", shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
     row: { flexDirection: "row", alignItems: "center", gap: 12 },
     between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
     center: { alignItems: "center" },
diff --git a/fe1-android/03-vi-tai-khoan/payment/hooks/usePayment.ts b/fe1-android/03-vi-tai-khoan/payment/hooks/usePayment.ts
index 3c0aa32..b10f311 100644
--- a/fe1-android/03-vi-tai-khoan/payment/hooks/usePayment.ts
+++ b/fe1-android/03-vi-tai-khoan/payment/hooks/usePayment.ts
@@ -1,10 +1,36 @@
 import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
+import { useAuth } from "../../../src/feature/auth/AuthContext";
+import { setPaymentUser } from "../services/session";
 import { getNotices, markRead } from "../services/notification.service";
 import { getBills, getHistory } from "../services/payment.service";
 
-export const useBills = () => useQuery({ queryKey: ["payment", "bills"], queryFn: getBills, staleTime: 0 });
-export const useHistory = () => useQuery({ queryKey: ["payment", "history"], queryFn: getHistory, staleTime: 0 });
-export const useNotices = () => useQuery({ queryKey: ["payment", "notices"], queryFn: getNotices, staleTime: 0 });
+// Gắn dữ liệu với tài khoản đang đăng nhập
+export function usePaymentUser() {
+    const { user } = useAuth();
+    const id = user?.id ?? "guest";
+    setPaymentUser(id, user?.role === "student");
+    return id;
+}
+
+export function useBills() {
+    const id = usePaymentUser();
+    return useQuery({ queryKey: ["payment", id, "bills"], queryFn: getBills, staleTime: 0 });
+}
+
+export function useHistory() {
+    const id = usePaymentUser();
+    return useQuery({ queryKey: ["payment", id, "history"], queryFn: getHistory, staleTime: 0 });
+}
+
+export function useNotices() {
+    const id = usePaymentUser();
+    return useQuery({ queryKey: ["payment", id, "notices"], queryFn: getNotices, staleTime: 0 });
+}
+
+// Cho header chung của nhóm trưởng
+export function useUnreadNoticeCount() {
+    return useNotices().data?.filter((notice) => !notice.read).length ?? 0;
+}
 
 // Thanh toán xong phải làm mới cả dữ liệu bên in ấn
 export function useRefreshPayment() {
@@ -12,6 +38,7 @@ export function useRefreshPayment() {
     return () => {
         client.invalidateQueries({ queryKey: ["payment"] });
         client.invalidateQueries({ queryKey: ["printing"] });
+        client.invalidateQueries({ queryKey: ["library"] });
     };
 }
 
@@ -19,6 +46,6 @@ export function useMarkRead() {
     const client = useQueryClient();
     return useMutation({
         mutationFn: markRead,
-        onSuccess: () => client.invalidateQueries({ queryKey: ["payment", "notices"] }),
+        onSuccess: () => client.invalidateQueries({ queryKey: ["payment"] }),
     });
 }
diff --git a/fe1-android/03-vi-tai-khoan/payment/mocks/payment.mock.ts b/fe1-android/03-vi-tai-khoan/payment/mocks/payment.mock.ts
index 8d7f771..8d3eec0 100644
--- a/fe1-android/03-vi-tai-khoan/payment/mocks/payment.mock.ts
+++ b/fe1-android/03-vi-tai-khoan/payment/mocks/payment.mock.ts
@@ -2,14 +2,25 @@ import type { Bill, Notice, Transaction } from "../types/payment";
 
 const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
 
-export const mockStore: { fines: Bill[]; history: Transaction[]; notices: Notice[] } = {
-    fines: [{ id: "fine-1", kind: "FINE", code: "PH-0032", title: "Phạt trả sách trễ", detail: "Quá hạn 3 ngày", amount: 6000 }],
-    history: [
-        { id: "tx-1", kind: "PRINT", title: "Phí in tài liệu", amount: 4000, method: "MOMO", status: "SUCCESS", at: daysAgo(3) },
-    ],
-    notices: [
-        { id: "n1", title: "Sách sắp đến hạn", body: "Còn 3 ngày để trả sách.", read: false, at: daysAgo(0) },
-        { id: "n2", title: "Đến hạn ngày mai", body: "Còn 1 ngày để trả sách.", read: false, at: daysAgo(1) },
-        { id: "n3", title: "Sách quá hạn", body: "Bạn có khoản phạt cần thanh toán.", read: true, at: daysAgo(2) },
-    ],
-};
+type Store = { fines: Bill[]; history: Transaction[]; notices: Notice[] };
+
+const stores = new Map<string, Store>();
+
+// Mỗi tài khoản một kho dữ liệu mẫu riêng. Sinh viên có sẵn khoản phạt, tài khoản khác thì trống.
+export function mockStoreFor(userId: string, isStudent: boolean): Store {
+    let store = stores.get(userId);
+    if (!store) {
+        store = !isStudent
+            ? { fines: [], history: [], notices: [] }
+            : {
+                  fines: [{ id: "fine-1", kind: "FINE", code: "PH-0032", title: "Phạt trả sách trễ", detail: "Quá hạn 3 ngày", amount: 6000 }],
+                  history: [],
+                  notices: [
+                      { id: "n1", title: "Sách sắp đến hạn", body: "Còn 3 ngày để trả sách.", read: false, at: daysAgo(0) },
+                      { id: "n2", title: "Sách quá hạn", body: "Bạn có khoản phạt cần thanh toán.", read: false, at: daysAgo(1) },
+                  ],
+              };
+        stores.set(userId, store);
+    }
+    return store;
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx
index 6d85e7a..ca82b63 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx
@@ -2,7 +2,7 @@ import { useState } from "react";
 import { Pressable, Text, View } from "react-native";
 
 import { radius, spacing } from "../../../src/shared/theme";
-import { colors } from "../components/palette";
+import { colors } from "../../../src/shared/theme";
 import { ErrorCard, Loading, Page, statusInfo, styles, TxRow } from "../components/ui";
 import { useHistory } from "../hooks/usePayment";
 import type { TxStatus } from "../types/payment";
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx
index 74e3182..708088f 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx
@@ -1,6 +1,6 @@
 import { Pressable, Text, View } from "react-native";
 
-import { colors } from "../components/palette";
+import { colors } from "../../../src/shared/theme";
 import { dateTime, ErrorCard, IconCircle, Loading, Page, styles } from "../components/ui";
 import { useMarkRead, useNotices } from "../hooks/usePayment";
 
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx
index 7fa5065..5cc6747 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx
@@ -2,7 +2,7 @@ import { useState } from "react";
 import { Pressable, Text, View } from "react-native";
 import Ionicons from "@expo/vector-icons/Ionicons";
 
-import { colors } from "../components/palette";
+import { colors } from "../../../src/shared/theme";
 import { Button, IconCircle, methodName, money, Page, styles } from "../components/ui";
 import type { Bill, Method } from "../types/payment";
 
@@ -42,7 +42,7 @@ export default function PaymentScreen({ bill, onBack, onContinue }: { bill: Bill
                     {item.id === "VIETQR" ? (
                         <IconCircle icon="qr-code-outline" />
                     ) : (
-                        <View style={[styles.circle, { backgroundColor: colors.momo }]}>
+                        <View style={[styles.circle, { backgroundColor: colors.accent }]}>
                             <Text style={{ color: colors.surface, fontSize: 28, fontWeight: "800" }}>m</Text>
                         </View>
                     )}
@@ -54,7 +54,7 @@ export default function PaymentScreen({ bill, onBack, onContinue }: { bill: Bill
                 </Pressable>
             ))}
 
-            <View style={[styles.card, styles.between, { backgroundColor: colors.cream, borderColor: colors.cream }]}>
+            <View style={[styles.card, styles.between, { backgroundColor: colors.surfaceSecondary, borderColor: colors.surfaceSecondary }]}>
                 <Text style={styles.bold}>Tổng thanh toán</Text>
                 <Text style={styles.heading}>{money(bill.amount)}</Text>
             </View>
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx
index 7104cb8..ba9e235 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx
@@ -6,9 +6,9 @@ import { useMutation, useQuery } from "@tanstack/react-query";
 import { env } from "../../../src/shared/config/env";
 import Ionicons from "@expo/vector-icons/Ionicons";
 
-import { colors } from "../components/palette";
+import { colors } from "../../../src/shared/theme";
 import { Button, ErrorCard, Loading, methodName, money, Page, styles } from "../components/ui";
-import { useRefreshPayment } from "../hooks/usePayment";
+import { usePaymentUser, useRefreshPayment } from "../hooks/usePayment";
 import { checkPaid, expirePayment, finishMockPayment, startPayment } from "../services/payment.service";
 import type { Bill, Method, TxStatus } from "../types/payment";
 
@@ -23,9 +23,10 @@ const corners = [
 
 export default function QrScreen({ bill, method, onBack, onDone }: Props) {
     const refresh = useRefreshPayment();
+    const userId = usePaymentUser();
     const [now, setNow] = useState(() => Date.now());
     const payment = useQuery({
-        queryKey: ["qr", bill.id, method],
+        queryKey: ["qr", userId, bill.id, method],
         queryFn: () => startPayment(bill, method),
         staleTime: 0,
         gcTime: 0,
@@ -43,7 +44,17 @@ export default function QrScreen({ bill, method, onBack, onDone }: Props) {
         refresh();
         if (status !== "PENDING") onDone(status);
     };
-    const check = useMutation({ mutationFn: () => checkPaid(bill), onSuccess: finish });
+    // Chỉ mode api mới hỏi server mỗi 5 giây; rời màn hình thì tự dừng
+    const check = useQuery({
+        queryKey: ["qr-status", userId, bill.id, info?.payment_ref],
+        queryFn: () => checkPaid(bill),
+        enabled: env.dataMode === "api" && !!info,
+        refetchInterval: 5000,
+        gcTime: 0,
+    });
+    useEffect(() => {
+        if (check.data === "SUCCESS") finish("SUCCESS");
+    }, [check.data]);
     const simulate = useMutation({
         mutationFn: (status: "SUCCESS" | "FAILED") => finishMockPayment(bill, info!.payment_ref, status),
         onSuccess: finish,
@@ -72,7 +83,7 @@ export default function QrScreen({ bill, method, onBack, onDone }: Props) {
             ) : (
                 <>
                     <View style={[styles.card, styles.center, { paddingVertical: 20, gap: 12 }]}>
-                        <View style={[styles.status, { backgroundColor: colors.warningBg, paddingHorizontal: 14, paddingVertical: 8 }]}>
+                        <View style={[styles.status, { backgroundColor: colors.surfaceSecondary, paddingHorizontal: 14, paddingVertical: 8 }]}>
                             <Ionicons name="time-outline" size={18} color={colors.warning} />
                             <Text style={{ color: colors.warning, fontWeight: "700" }}>Đang chờ thanh toán</Text>
                         </View>
@@ -87,14 +98,19 @@ export default function QrScreen({ bill, method, onBack, onDone }: Props) {
                             </View>
                         ) : null}
                         {env.dataMode === "mock" && <Text style={[styles.status, styles.muted, { backgroundColor: colors.border }]}>QR mẫu, không dùng để chuyển tiền</Text>}
-                        <View style={[styles.status, { backgroundColor: colors.cream, paddingHorizontal: 16, paddingVertical: 10 }]}>
+                        <View style={[styles.status, { backgroundColor: colors.surfaceSecondary, paddingHorizontal: 16, paddingVertical: 10 }]}>
                             <Text style={{ color: colors.accent, fontWeight: "700" }}>Mã hết hạn sau {clock}</Text>
                         </View>
                         <Text style={styles.muted}>{method === "VIETQR" ? "Mở ứng dụng ngân hàng để quét mã" : "Mở ví MoMo để quét mã"}</Text>
                     </View>
-                    {check.isError && <ErrorCard error={check.error} onRetry={() => check.mutate()} />}
+                    {check.isError && <ErrorCard error={check.error} onRetry={() => check.refetch()} />}
                     {url && <Button title="Mở trang thanh toán" onPress={() => Linking.openURL(url)} />}
-                    <Button title="Kiểm tra trạng thái" outline loading={check.isPending} onPress={() => check.mutate()} />
+                    {env.dataMode === "api" && (
+                        <>
+                            <Button title="Kiểm tra trạng thái" outline loading={check.isFetching} onPress={() => check.refetch()} />
+                            <Button title="Tải lại mã QR" outline loading={payment.isFetching} onPress={() => payment.refetch()} />
+                        </>
+                    )}
                     <Pressable accessibilityRole="button" onPress={onBack}>
                         <Text style={styles.link}>Hủy thanh toán</Text>
                     </Pressable>
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx
index 82cb243..b22e886 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx
@@ -1,39 +1,35 @@
 import { Pressable, Text, View } from "react-native";
 
 import { useFreeQuota } from "../../../02-in-an/hooks/usePrinting";
-import { useRouter } from "expo-router";
 import Ionicons from "@expo/vector-icons/Ionicons";
 
 import { radius, spacing } from "../../../src/shared/theme";
-import { colors } from "../components/palette";
+import { colors } from "../../../src/shared/theme";
 import { ErrorCard, IconButton, IconCircle, Loading, money, Page, styles, TxRow } from "../components/ui";
-import { useBills, useHistory, useNotices } from "../hooks/usePayment";
+import { useBills, useHistory } from "../hooks/usePayment";
 import type { Bill } from "../types/payment";
 
-type Props = { onPay: (bill: Bill) => void; onHistory: () => void; onNotices: () => void };
+type Props = { onPay: (bill: Bill) => void; onHistory: () => void };
 
-export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props) {
-    const router = useRouter();
+export default function WalletHomeScreen({ onPay, onHistory }: Props) {
     const quota = useFreeQuota();
     const bills = useBills();
     const history = useHistory();
-    const notices = useNotices();
-    const unread = notices.data?.filter((n) => !n.read).length;
     const percent = quota.data?.granted ? Math.round((quota.data.remaining / quota.data.granted) * 100) : 0;
     const total = bills.data?.reduce((sum, b) => sum + b.amount, 0) ?? 0;
     const white = { color: colors.surface };
 
     return (
         <Page
-            title="Smart-Lib UTH"
-            right={
-                <>
-                    <IconButton icon="notifications-outline" label="Thông báo" badge={unread} onPress={onNotices} />
-                    <IconButton icon="time-outline" label="Lịch sử giao dịch" onPress={onHistory} />
-                </>
-            }
+            title="Ví"
+            right={<IconButton icon="time-outline" label="Lịch sử giao dịch" onPress={onHistory} />}
         >
-            {quota.isPending ? <Loading /> : quota.isError ? <ErrorCard error={quota.error} onRetry={quota.refetch} /> : (
+            {quota.isPending ? <Loading /> : quota.isError ? <ErrorCard error={quota.error} onRetry={quota.refetch} /> : !quota.data.eligible || !quota.data.granted ? (
+                <View style={styles.card}>
+                    <Text style={styles.bold}>Tờ in miễn phí</Text>
+                    <Text style={styles.muted}>Tài khoản này không được hưởng ưu đãi in miễn phí.</Text>
+                </View>
+            ) : (
                 <View style={{ borderRadius: radius.xl, backgroundColor: colors.primary, padding: spacing.md, gap: spacing.sm, overflow: "hidden" }}>
                     <View style={{ position: "absolute", right: -50, bottom: -70, width: 220, height: 140, borderRadius: radius.full, backgroundColor: colors.primaryDark }} />
                     <View style={{ position: "absolute", right: 20, top: 16, opacity: 0.35 }}>
@@ -43,7 +39,7 @@ export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props)
                     <Text style={[styles.amount, white]}>{quota.data.remaining} <Text style={{ fontSize: 20 }}>/ {quota.data.granted} tờ</Text></Text>
                     <View style={styles.row}>
                         <View style={[styles.flex, { height: 10, borderRadius: radius.full, backgroundColor: "rgba(255,255,255,0.28)" }]}>
-                            <View style={{ height: 10, borderRadius: radius.full, width: `${percent}%`, backgroundColor: colors.mint }} />
+                            <View style={{ height: 10, borderRadius: radius.full, width: `${percent}%`, backgroundColor: colors.primaryLight }} />
                         </View>
                         <Text style={[white, { fontWeight: "700" }]}>{percent}%</Text>
                     </View>
@@ -53,19 +49,14 @@ export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props)
 
             {bills.isPending ? <Loading /> : bills.isError ? <ErrorCard error={bills.error} onRetry={bills.refetch} /> : (
                 <>
-                    <Pressable
-                        accessibilityRole="button"
-                        disabled={!bills.data.length}
-                        onPress={() => onPay(bills.data[0])}
-                        style={[styles.card, styles.row, { backgroundColor: colors.cream, borderColor: colors.cream }]}
-                    >
+                    <View style={[styles.card, styles.row, { backgroundColor: colors.surfaceSecondary }]}>
                         <Ionicons name="cash-outline" size={34} color={colors.accent} />
                         <View style={styles.flex}>
-                            <Text style={styles.bold}>Cần thanh toán</Text>
+                            <Text style={styles.bold}>Tổng cần thanh toán ({bills.data.length} khoản)</Text>
                             <Text style={[styles.heading, { fontSize: 24 }]}>{money(total)}</Text>
+                            <Text style={styles.muted}>Chọn khoản bên dưới để trả.</Text>
                         </View>
-                        <Ionicons name="chevron-forward" size={22} color={colors.text} />
-                    </Pressable>
+                    </View>
                     {bills.data.length === 0 && <Text style={styles.muted}>Bạn không còn khoản nào cần trả.</Text>}
                     {bills.data.map((bill) => (
                         <View key={bill.id} style={[styles.card, styles.row]}>
@@ -90,15 +81,6 @@ export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props)
                 </Pressable>
             </View>
             {history.isError ? <ErrorCard error={history.error} onRetry={history.refetch} /> : history.data?.slice(0, 3).map((tx) => <TxRow key={tx.id} tx={tx} />)}
-
-            <Pressable
-                accessibilityRole="button"
-                accessibilityLabel="Mở trợ lý AI"
-                onPress={() => router.push("/assistant")}
-                style={{ alignSelf: "flex-end", width: 56, height: 56, borderRadius: radius.full, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" }}
-            >
-                <Ionicons name="chatbubble-ellipses" size={28} color={colors.surface} />
-            </Pressable>
         </Page>
     );
 }
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/WalletScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/WalletScreen.tsx
index 9f2dabe..305cf4b 100644
--- a/fe1-android/03-vi-tai-khoan/payment/screens/WalletScreen.tsx
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/WalletScreen.tsx
@@ -1,5 +1,7 @@
 import { useEffect, useState } from "react";
 import { BackHandler } from "react-native";
+import { useLocalSearchParams, useRouter } from "expo-router";
+import { useBills } from "../hooks/usePayment";
 
 import type { Bill, Method, TxStatus } from "../types/payment";
 import HistoryScreen from "./HistoryScreen";
@@ -18,6 +20,24 @@ type View =
 export default function WalletScreen() {
     const [view, setView] = useState<View>({ name: "home" });
     const home = () => setView({ name: "home" });
+    const router = useRouter();
+    const params = useLocalSearchParams<{ billId?: string; view?: string }>();
+    const bills = useBills();
+
+    // TV2/TV3 gọi: router.push({ pathname: "/wallet", params: { billId } })
+    // Header chung gọi: params { view: "notices" }
+    useEffect(() => {
+        if (params.view === "notices") {
+            setView({ name: "notices" });
+        } else if (params.billId) {
+            if (bills.isFetching || !bills.data) return;
+            const bill = bills.data.find((item) => item.id === params.billId);
+            setView(bill ? { name: "pay", bill } : { name: "home" });
+        } else {
+            return;
+        }
+        router.setParams({ billId: undefined, view: undefined });
+    }, [params.billId, params.view, bills.data, bills.isFetching]);
 
     // Nút Back của Android quay về trang Ví
     useEffect(() => {
@@ -60,7 +80,6 @@ export default function WalletScreen() {
                 <WalletHomeScreen
                     onPay={(bill) => setView({ name: "pay", bill })}
                     onHistory={() => setView({ name: "history" })}
-                    onNotices={() => setView({ name: "notices" })}
                 />
             );
     }
diff --git a/fe1-android/03-vi-tai-khoan/payment/services/notification.service.ts b/fe1-android/03-vi-tai-khoan/payment/services/notification.service.ts
index ccb1dc0..266e896 100644
--- a/fe1-android/03-vi-tai-khoan/payment/services/notification.service.ts
+++ b/fe1-android/03-vi-tai-khoan/payment/services/notification.service.ts
@@ -1,5 +1,5 @@
 import { env } from "../../../src/shared/config/env";
-import { mockStore } from "../mocks/payment.mock";
+import { mockStore } from "./session";
 import type { Notice } from "../types/payment";
 
 function requireMock() {
@@ -10,10 +10,10 @@ function requireMock() {
 
 export async function getNotices(): Promise<Notice[]> {
     requireMock();
-    return [...mockStore.notices];
+    return [...mockStore().notices];
 }
 
 export async function markRead(id: string) {
     requireMock();
-    mockStore.notices = mockStore.notices.map((n) => (n.id === id ? { ...n, read: true } : n));
+    mockStore().notices = mockStore().notices.map((n) => (n.id === id ? { ...n, read: true } : n));
 }
diff --git a/fe1-android/03-vi-tai-khoan/payment/services/payment.service.ts b/fe1-android/03-vi-tai-khoan/payment/services/payment.service.ts
index f86d2d7..52b7b92 100644
--- a/fe1-android/03-vi-tai-khoan/payment/services/payment.service.ts
+++ b/fe1-android/03-vi-tai-khoan/payment/services/payment.service.ts
@@ -2,7 +2,7 @@ import api from "../../../src/shared/api/client";
 import { env } from "../../../src/shared/config/env";
 import { mockPayJobSuccess } from "../../../02-in-an/mocks/printing.mock";
 import { getMyPrintJobs, getPrintJobDetail } from "../../../02-in-an/services/printing.service";
-import { mockStore } from "../mocks/payment.mock";
+import { mockStore, paymentUserId } from "./session";
 import type { Bill, Method, PaymentInfo, Transaction, TxStatus } from "../types/payment";
 
 type Fine = { id: string; amount: number; status: string; title_name?: string | null };
@@ -11,10 +11,11 @@ const isMock = () => env.dataMode === "mock";
 // Khoản đang chờ: mở lại thì dùng lại mã cũ, không tạo thanh toán thứ hai
 const pending = new Map<string, { method: Method; info: PaymentInfo }>();
 const idemKeys = new Map<string, string>();
+const keyOf = (bill: Bill) => `${paymentUserId()}:${bill.id}`;
 
 async function getFineBills(): Promise<Bill[]> {
     if (isMock()) {
-        return [...mockStore.fines];
+        return [...mockStore().fines];
     }
     const res = await api.get<Fine[]>("/me/fines", { params: { status: "UNPAID" } });
     return res.data.map((fine) => ({
@@ -44,17 +45,17 @@ export async function getHistory(): Promise<Transaction[]> {
     if (!isMock()) {
         throw new Error("Chưa có API lịch sử giao dịch");
     }
-    return [...mockStore.history];
+    return [...mockStore().history];
 }
 
 function setMockStatus(ref: string, status: TxStatus) {
-    mockStore.history = mockStore.history.map((tx) => (tx.id === ref ? { ...tx, status } : tx));
+    mockStore().history = mockStore().history.map((tx) => (tx.id === ref ? { ...tx, status } : tx));
 }
 
 export async function startPayment(bill: Bill, method: Method): Promise<PaymentInfo> {
-    const old = pending.get(bill.id);
-    if (old && Date.parse(old.info.expires_at) > Date.now()) {
-        if (old.method === method || !isMock()) {
+    const old = pending.get(keyOf(bill));
+    if (isMock() && old && Date.parse(old.info.expires_at) > Date.now()) {
+        if (old.method === method) {
             return old.info;
         }
         setMockStatus(old.info.payment_ref, "FAILED");
@@ -69,13 +70,13 @@ export async function startPayment(bill: Bill, method: Method): Promise<PaymentI
             qr_content: `MOCK|${method}|${bill.code}|${bill.amount}`,
             expires_at: new Date(Date.now() + 5 * 60000).toISOString(),
         };
-        mockStore.history = [
+        mockStore().history = [
             { id: ref, kind: bill.kind, title: bill.title, amount: bill.amount, method, status: "PENDING", at: new Date().toISOString() },
-            ...mockStore.history,
+            ...mockStore().history,
         ];
     } else if (bill.kind === "FINE") {
-        const key = idemKeys.get(bill.id) ?? `${bill.id}-${Date.now().toString(36)}`;
-        idemKeys.set(bill.id, key);
+        const key = idemKeys.get(keyOf(bill)) ?? `${bill.id}-${Date.now().toString(36)}`;
+        idemKeys.set(keyOf(bill), key);
         const res = await api.post<{ payment: PaymentInfo | null }>(`/fines/${bill.id}/pay`, undefined, {
             headers: { "Idempotency-Key": key },
         });
@@ -91,13 +92,13 @@ export async function startPayment(bill: Bill, method: Method): Promise<PaymentI
         info = job.payment;
     }
 
-    pending.set(bill.id, { method, info });
+    pending.set(keyOf(bill), { method, info });
     return info;
 }
 
 export function expirePayment(bill: Bill, ref: string) {
-    pending.delete(bill.id);
-    idemKeys.delete(bill.id);
+    pending.delete(keyOf(bill));
+    idemKeys.delete(keyOf(bill));
     if (isMock()) {
         setMockStatus(ref, "EXPIRED");
     }
@@ -120,18 +121,18 @@ export async function finishMockPayment(bill: Bill, ref: string, status: "SUCCES
     if (!isMock()) {
         throw new Error("Chỉ giả lập được ở mode mock");
     }
-    pending.delete(bill.id);
+    pending.delete(keyOf(bill));
     setMockStatus(ref, status);
 
     if (status === "SUCCESS") {
         if (bill.kind === "PRINT") {
             mockPayJobSuccess(bill.id);
         } else {
-            mockStore.fines = mockStore.fines.filter((fine) => fine.id !== bill.id);
+            mockStore().fines = mockStore().fines.filter((fine) => fine.id !== bill.id);
         }
-        mockStore.notices = [
+        mockStore().notices = [
             { id: ref, title: "Thanh toán thành công", body: `${bill.title} (${bill.code})`, read: false, at: new Date().toISOString() },
-            ...mockStore.notices,
+            ...mockStore().notices,
         ];
     }
     return status;
diff --git a/fe1-android/03-vi-tai-khoan/payment/services/session.ts b/fe1-android/03-vi-tai-khoan/payment/services/session.ts
new file mode 100644
index 0000000..badf855
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/services/session.ts
@@ -0,0 +1,10 @@
+import { mockStoreFor } from "../mocks/payment.mock";
+
+let current = { id: "guest", isStudent: false };
+
+export function setPaymentUser(id: string, isStudent: boolean) {
+    current = { id, isStudent };
+}
+
+export const paymentUserId = () => current.id;
+export const mockStore = () => mockStoreFor(current.id, current.isStudent);
TV4PATCH
git apply --index /tmp/tv4c.patch
git rm -q tv4c.sh
git commit -qm "fix(payment): theme chung, dữ liệu theo tài khoản, tự kiểm tra trạng thái"
git fetch -q origin develop/fe1
git merge -q --no-edit origin/develop/fe1
(cd fe1-android && npm ci && npx tsc --noEmit)
git push -q
echo "XONG: đã đẩy lên GitHub"
