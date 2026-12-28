#!/usr/bin/env bash
# Áp dụng giao diện Ví mới (TV4). Chạy ở thư mục gốc repo: bash tv4.sh
set -e
test "$(git branch --show-current)" = "feat/fe1-payment" || { echo "Sai nhánh, cần feat/fe1-payment"; exit 1; }
git fetch origin develop/fe1
git merge --no-edit origin/develop/fe1
cat > /tmp/tv4.patch <<'TV4PATCH'
diff --git a/fe1-android/03-vi-tai-khoan/components/FinePaymentCard.tsx b/fe1-android/03-vi-tai-khoan/components/FinePaymentCard.tsx
deleted file mode 100644
index 5560521..0000000
--- a/fe1-android/03-vi-tai-khoan/components/FinePaymentCard.tsx
+++ /dev/null
@@ -1,63 +0,0 @@
-import { Linking, StyleSheet, Text, View } from "react-native";
-import { useMutation, useQueryClient } from "@tanstack/react-query";
-
-import { getApiErrorMessage } from "../../src/shared/api/error";
-import AppButton from "../../src/shared/components/AppButton";
-import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
-import { Bill, forgetPaymentKey, isFinePaid, payFine } from "../services/payment";
-
-export default function FinePaymentCard({ bill, onClose }: { bill: Bill; onClose: () => void }) {
-    const queryClient = useQueryClient();
-    const pay = useMutation({ mutationFn: () => payFine(bill.id) });
-    const check = useMutation({
-        mutationFn: () => isFinePaid(bill.id),
-        onSuccess: (paid) => {
-            if (paid) {
-                queryClient.invalidateQueries({ queryKey: ["payment"] });
-            }
-        },
-    });
-
-    const payment = pay.data;
-    const expired = payment ? Date.parse(payment.expires_at) < Date.now() : false;
-    const error = pay.error ?? check.error;
-    const url = payment?.pay_url?.startsWith("https://") ? payment.pay_url : null;
-
-    const renew = () => {
-        forgetPaymentKey(bill.id);
-        pay.reset();
-        check.reset();
-    };
-
-    return (
-        <View style={styles.card}>
-            <Text style={styles.text}>{bill.title}</Text>
-            <Text style={styles.amount}>{bill.amount.toLocaleString("vi-VN")} ₫</Text>
-            {error && <Text style={styles.error}>{getApiErrorMessage(error)}</Text>}
-
-            {check.data ? (
-                <Text style={styles.success}>Đã thanh toán</Text>
-            ) : !payment ? (
-                <AppButton title="Tạo thanh toán" loading={pay.isPending} onPress={() => pay.mutate()} />
-            ) : (
-                <>
-                    {payment.qr_content && <Text selectable style={styles.text}>{payment.qr_content}</Text>}
-                    {url && !expired && <AppButton title="Mở trang thanh toán" onPress={() => Linking.openURL(url)} />}
-                    <Text style={styles.text}>{expired ? "Mã đã hết hạn" : "Đang chờ thanh toán"}</Text>
-                    <AppButton title="Kiểm tra trạng thái" loading={check.isPending} onPress={() => check.mutate()} />
-                    {expired && <AppButton title="Tạo mã mới" onPress={renew} />}
-                </>
-            )}
-
-            <AppButton title="Quay lại" onPress={onClose} />
-        </View>
-    );
-}
-
-const styles = StyleSheet.create({
-    card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm },
-    text: { color: colors.textSecondary },
-    amount: { color: colors.text, fontSize: fontSize.hero, fontWeight: "bold" },
-    error: { color: colors.error },
-    success: { color: colors.success, fontSize: fontSize.lg, fontWeight: "bold" },
-});
diff --git a/fe1-android/03-vi-tai-khoan/components/NotificationList.tsx b/fe1-android/03-vi-tai-khoan/components/NotificationList.tsx
deleted file mode 100644
index 1e61900..0000000
--- a/fe1-android/03-vi-tai-khoan/components/NotificationList.tsx
+++ /dev/null
@@ -1,69 +0,0 @@
-import { useState } from "react";
-import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
-
-import AppButton from "../../src/shared/components/AppButton";
-import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
-import { useMarkRead, useNotices } from "../hooks/useWallet";
-
-export default function NotificationList() {
-    const [open, setOpen] = useState(false);
-    const notices = useNotices();
-    const read = useMarkRead();
-
-    if (notices.isPending) {
-        return <ActivityIndicator color={colors.primary} />;
-    }
-
-    if (notices.isError) {
-        return (
-            <View style={styles.card}>
-                <Text style={styles.body}>{notices.error.message}</Text>
-                <AppButton title="Thử lại" onPress={() => notices.refetch()} />
-            </View>
-        );
-    }
-
-    const unread = notices.data.filter((item) => !item.read).length;
-
-    return (
-        <View style={styles.card}>
-            <Pressable accessibilityRole="button" onPress={() => setOpen(!open)}>
-                <Text style={styles.heading}>
-                    Thông báo ({unread} chưa đọc) {open ? "▲" : "▼"}
-                </Text>
-            </Pressable>
-
-            {open && notices.data.length === 0 && <Text style={styles.body}>Chưa có thông báo.</Text>}
-
-            {open &&
-                notices.data.map((item) => (
-                    <Pressable
-                        key={item.id}
-                        accessibilityRole="button"
-                        disabled={item.read || read.isPending}
-                        onPress={() => read.mutate(item.id)}
-                        style={[styles.item, !item.read && styles.unread]}
-                    >
-                        <Text style={styles.title}>{item.title}</Text>
-                        <Text style={styles.body}>{item.body}</Text>
-                    </Pressable>
-                ))}
-        </View>
-    );
-}
-
-const styles = StyleSheet.create({
-    card: {
-        backgroundColor: colors.surface,
-        borderRadius: radius.lg,
-        borderWidth: 2,
-        borderColor: colors.border,
-        padding: spacing.md,
-        gap: spacing.sm,
-    },
-    heading: { fontSize: fontSize.lg, fontWeight: "bold", color: colors.text },
-    item: { padding: spacing.sm, borderRadius: radius.sm },
-    unread: { backgroundColor: colors.primaryLight },
-    title: { color: colors.text, fontWeight: "600" },
-    body: { color: colors.textSecondary },
-});
diff --git a/fe1-android/03-vi-tai-khoan/hooks/useWallet.ts b/fe1-android/03-vi-tai-khoan/hooks/useWallet.ts
deleted file mode 100644
index fd03659..0000000
--- a/fe1-android/03-vi-tai-khoan/hooks/useWallet.ts
+++ /dev/null
@@ -1,28 +0,0 @@
-import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
-
-import { getNotices, markRead } from "../services/notification";
-import { finishMockPayment, getOverview } from "../services/payment";
-
-export function useOverview() {
-    return useQuery({ queryKey: ["payment"], queryFn: getOverview });
-}
-
-export function useMockPayment() {
-    const queryClient = useQueryClient();
-    return useMutation({
-        mutationFn: finishMockPayment,
-        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["payment"] }),
-    });
-}
-
-export function useNotices() {
-    return useQuery({ queryKey: ["notices"], queryFn: getNotices });
-}
-
-export function useMarkRead() {
-    const queryClient = useQueryClient();
-    return useMutation({
-        mutationFn: markRead,
-        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notices"] }),
-    });
-}
diff --git a/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx b/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx
new file mode 100644
index 0000000..e54f56d
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/components/ui.tsx
@@ -0,0 +1,114 @@
+import type { ComponentProps, ReactNode } from "react";
+import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
+import { SafeAreaView } from "react-native-safe-area-context";
+import Ionicons from "@expo/vector-icons/Ionicons";
+
+import { getApiErrorMessage } from "../../../src/shared/api/error";
+import AppButton from "../../../src/shared/components/AppButton";
+import { colors, fontSize, radius, spacing } from "../../../src/shared/theme";
+import type { Transaction, TxStatus } from "../types/payment";
+
+type IconName = ComponentProps<typeof Ionicons>["name"];
+
+export const money = (n: number) => `${n.toLocaleString("vi-VN")} ₫`;
+export const dateTime = (iso: string) => new Date(iso).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
+export const methodName = { VIETQR: "VietQR", MOMO: "MoMo" };
+export const statusInfo: Record<TxStatus, { label: string; color: string; icon: IconName }> = {
+    PENDING: { label: "Đang chờ", color: colors.warning, icon: "time-outline" },
+    SUCCESS: { label: "Thành công", color: colors.success, icon: "checkmark-circle-outline" },
+    FAILED: { label: "Thất bại", color: colors.error, icon: "close-circle-outline" },
+    EXPIRED: { label: "Hết hạn", color: colors.error, icon: "alert-circle-outline" },
+};
+
+export function IconButton({ icon, label, onPress, badge }: { icon: IconName; label: string; onPress: () => void; badge?: number }) {
+    return (
+        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.iconButton}>
+            <Ionicons name={icon} size={24} color={colors.primary} />
+            {badge ? <Text style={styles.badge}>{badge}</Text> : null}
+        </Pressable>
+    );
+}
+
+export function Page({ title, onBack, right, children }: { title: string; onBack?: () => void; right?: ReactNode; children: ReactNode }) {
+    return (
+        <SafeAreaView style={styles.page} edges={["top"]}>
+            <View style={styles.header}>
+                {onBack && <IconButton icon="arrow-back" label="Quay lại" onPress={onBack} />}
+                <Text style={styles.title}>{title}</Text>
+                {right}
+            </View>
+            <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
+        </SafeAreaView>
+    );
+}
+
+export function IconCircle({ icon }: { icon: IconName }) {
+    return (
+        <View style={styles.circle}>
+            <Ionicons name={icon} size={24} color={colors.primary} />
+        </View>
+    );
+}
+
+export function StatusLabel({ status }: { status: TxStatus }) {
+    const info = statusInfo[status];
+    return (
+        <View style={styles.status}>
+            <Ionicons name={info.icon} size={14} color={info.color} />
+            <Text style={{ color: info.color, fontSize: fontSize.xs }}>{info.label}</Text>
+        </View>
+    );
+}
+
+export function TxRow({ tx }: { tx: Transaction }) {
+    return (
+        <View style={[styles.card, styles.row]}>
+            <IconCircle icon={tx.kind === "PRINT" ? "print-outline" : "book-outline"} />
+            <View style={styles.flex}>
+                <Text style={styles.bold}>{tx.title}</Text>
+                <Text style={styles.muted}>{dateTime(tx.at)}, {methodName[tx.method]}</Text>
+            </View>
+            <View style={styles.end}>
+                <Text style={styles.bold}>{money(tx.amount)}</Text>
+                <StatusLabel status={tx.status} />
+            </View>
+        </View>
+    );
+}
+
+export function Loading() {
+    return <ActivityIndicator size="large" color={colors.primary} />;
+}
+
+export function ErrorCard({ error, onRetry }: { error: unknown; onRetry: () => void }) {
+    // Lỗi do app tự ném đã có câu tiếng Việt, lỗi mạng thì dùng hàm chung
+    const message = error instanceof Error && !("isAxiosError" in error) ? error.message : getApiErrorMessage(error);
+    return (
+        <View style={styles.card}>
+            <Text style={{ color: colors.error }}>{message}</Text>
+            <AppButton title="Thử lại" onPress={onRetry} />
+        </View>
+    );
+}
+
+export const styles = StyleSheet.create({
+    page: { flex: 1, backgroundColor: colors.background },
+    header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingHorizontal: spacing.md, minHeight: 56 },
+    title: { flex: 1, fontSize: fontSize.xl, fontWeight: "bold", color: colors.primary },
+    content: { padding: spacing.md, gap: spacing.md, paddingBottom: spacing.xl },
+    card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: spacing.md, gap: spacing.sm },
+    row: { flexDirection: "row", alignItems: "center" },
+    between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
+    center: { alignItems: "center" },
+    end: { alignItems: "flex-end" },
+    flex: { flex: 1 },
+    heading: { fontSize: fontSize.md, fontWeight: "bold", color: colors.text },
+    bold: { color: colors.text, fontWeight: "600" },
+    muted: { color: colors.textSecondary, fontSize: fontSize.sm },
+    amount: { fontSize: fontSize.hero, fontWeight: "bold", color: colors.primary },
+    link: { color: colors.primary, fontWeight: "600", textAlign: "center", padding: spacing.sm },
+    circle: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.primaryLight, alignItems: "center", justifyContent: "center" },
+    status: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
+    iconButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
+    badge: { position: "absolute", top: 2, right: 2, minWidth: 18, borderRadius: radius.full, overflow: "hidden", textAlign: "center", fontSize: fontSize.xs, color: colors.surface, backgroundColor: colors.error },
+});
diff --git a/fe1-android/03-vi-tai-khoan/payment/hooks/usePayment.ts b/fe1-android/03-vi-tai-khoan/payment/hooks/usePayment.ts
new file mode 100644
index 0000000..3c0aa32
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/hooks/usePayment.ts
@@ -0,0 +1,24 @@
+import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
+import { getNotices, markRead } from "../services/notification.service";
+import { getBills, getHistory } from "../services/payment.service";
+
+export const useBills = () => useQuery({ queryKey: ["payment", "bills"], queryFn: getBills, staleTime: 0 });
+export const useHistory = () => useQuery({ queryKey: ["payment", "history"], queryFn: getHistory, staleTime: 0 });
+export const useNotices = () => useQuery({ queryKey: ["payment", "notices"], queryFn: getNotices, staleTime: 0 });
+
+// Thanh toán xong phải làm mới cả dữ liệu bên in ấn
+export function useRefreshPayment() {
+    const client = useQueryClient();
+    return () => {
+        client.invalidateQueries({ queryKey: ["payment"] });
+        client.invalidateQueries({ queryKey: ["printing"] });
+    };
+}
+
+export function useMarkRead() {
+    const client = useQueryClient();
+    return useMutation({
+        mutationFn: markRead,
+        onSuccess: () => client.invalidateQueries({ queryKey: ["payment", "notices"] }),
+    });
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/mocks/payment.mock.ts b/fe1-android/03-vi-tai-khoan/payment/mocks/payment.mock.ts
new file mode 100644
index 0000000..8d7f771
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/mocks/payment.mock.ts
@@ -0,0 +1,15 @@
+import type { Bill, Notice, Transaction } from "../types/payment";
+
+const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString();
+
+export const mockStore: { fines: Bill[]; history: Transaction[]; notices: Notice[] } = {
+    fines: [{ id: "fine-1", kind: "FINE", code: "PH-0032", title: "Phạt trả sách trễ", detail: "Quá hạn 3 ngày", amount: 6000 }],
+    history: [
+        { id: "tx-1", kind: "PRINT", title: "Phí in tài liệu", amount: 4000, method: "MOMO", status: "SUCCESS", at: daysAgo(3) },
+    ],
+    notices: [
+        { id: "n1", title: "Sách sắp đến hạn", body: "Còn 3 ngày để trả sách.", read: false, at: daysAgo(0) },
+        { id: "n2", title: "Đến hạn ngày mai", body: "Còn 1 ngày để trả sách.", read: false, at: daysAgo(1) },
+        { id: "n3", title: "Sách quá hạn", body: "Bạn có khoản phạt cần thanh toán.", read: true, at: daysAgo(2) },
+    ],
+};
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx
new file mode 100644
index 0000000..f775a41
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/HistoryScreen.tsx
@@ -0,0 +1,48 @@
+import { useState } from "react";
+import { Pressable, Text, View } from "react-native";
+
+import { colors, radius, spacing } from "../../../src/shared/theme";
+import { ErrorCard, Loading, Page, statusInfo, styles, TxRow } from "../components/ui";
+import { useHistory } from "../hooks/usePayment";
+import type { TxStatus } from "../types/payment";
+
+const filters: (TxStatus | "ALL")[] = ["ALL", "SUCCESS", "PENDING", "FAILED", "EXPIRED"];
+
+export default function HistoryScreen({ onBack }: { onBack: () => void }) {
+    const [filter, setFilter] = useState<TxStatus | "ALL">("ALL");
+    const history = useHistory();
+    const rows = history.data?.filter((tx) => filter === "ALL" || tx.status === filter) ?? [];
+    const month = (iso: string) => `Tháng ${new Date(iso).getMonth() + 1}/${new Date(iso).getFullYear()}`;
+
+    return (
+        <Page title="Lịch sử giao dịch" onBack={onBack}>
+            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
+                {filters.map((item) => (
+                    <Pressable
+                        key={item}
+                        accessibilityRole="button"
+                        accessibilityState={{ selected: filter === item }}
+                        onPress={() => setFilter(item)}
+                        style={{ borderRadius: radius.full, borderWidth: 1, borderColor: colors.primary, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: filter === item ? colors.primary : colors.surface }}
+                    >
+                        <Text style={{ color: filter === item ? colors.surface : colors.primary }}>
+                            {item === "ALL" ? "Tất cả" : statusInfo[item].label}
+                        </Text>
+                    </Pressable>
+                ))}
+            </View>
+
+            {history.isPending ? <Loading /> : history.isError ? <ErrorCard error={history.error} onRetry={history.refetch} /> : (
+                <>
+                    {rows.length === 0 && <Text style={styles.muted}>Không có giao dịch.</Text>}
+                    {rows.map((tx, i) => (
+                        <View key={tx.id} style={{ gap: spacing.sm }}>
+                            {(i === 0 || month(rows[i - 1].at) !== month(tx.at)) && <Text style={styles.heading}>{month(tx.at)}</Text>}
+                            <TxRow tx={tx} />
+                        </View>
+                    ))}
+                </>
+            )}
+        </Page>
+    );
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx
new file mode 100644
index 0000000..708088f
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/NotificationScreen.tsx
@@ -0,0 +1,36 @@
+import { Pressable, Text, View } from "react-native";
+
+import { colors } from "../../../src/shared/theme";
+import { dateTime, ErrorCard, IconCircle, Loading, Page, styles } from "../components/ui";
+import { useMarkRead, useNotices } from "../hooks/usePayment";
+
+export default function NotificationScreen({ onBack }: { onBack: () => void }) {
+    const notices = useNotices();
+    const read = useMarkRead();
+
+    return (
+        <Page title="Thông báo" onBack={onBack}>
+            {notices.isPending ? <Loading /> : notices.isError ? <ErrorCard error={notices.error} onRetry={notices.refetch} /> : (
+                <>
+                    {notices.data.length === 0 && <Text style={styles.muted}>Chưa có thông báo.</Text>}
+                    {notices.data.map((item) => (
+                        <Pressable
+                            key={item.id}
+                            accessibilityRole="button"
+                            disabled={item.read || read.isPending}
+                            onPress={() => read.mutate(item.id)}
+                            style={[styles.card, styles.row, !item.read && { backgroundColor: colors.primaryLight }]}
+                        >
+                            <IconCircle icon="notifications-outline" />
+                            <View style={styles.flex}>
+                                <Text style={styles.bold}>{item.title}</Text>
+                                <Text style={styles.muted}>{item.body}</Text>
+                                <Text style={styles.muted}>{dateTime(item.at)}</Text>
+                            </View>
+                        </Pressable>
+                    ))}
+                </>
+            )}
+        </Page>
+    );
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx
new file mode 100644
index 0000000..396fff4
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/PaymentScreen.tsx
@@ -0,0 +1,53 @@
+import { useState } from "react";
+import { Pressable, Text, View } from "react-native";
+import Ionicons from "@expo/vector-icons/Ionicons";
+
+import AppButton from "../../../src/shared/components/AppButton";
+import { colors } from "../../../src/shared/theme";
+import { IconCircle, methodName, money, Page, styles } from "../components/ui";
+import type { Bill, Method } from "../types/payment";
+
+const methods: { id: Method; note: string }[] = [
+    { id: "VIETQR", note: "Quét bằng ứng dụng ngân hàng" },
+    { id: "MOMO", note: "Thanh toán qua ví MoMo" },
+];
+
+export default function PaymentScreen({ bill, onBack, onContinue }: { bill: Bill; onBack: () => void; onContinue: (method: Method) => void }) {
+    const [method, setMethod] = useState<Method>("VIETQR");
+
+    return (
+        <Page title="Thanh toán" onBack={onBack}>
+            <View style={[styles.card, styles.center]}>
+                <IconCircle icon={bill.kind === "PRINT" ? "print-outline" : "book-outline"} />
+                <Text style={styles.bold}>{bill.title}</Text>
+                <Text style={styles.muted}>{bill.detail}</Text>
+                <Text style={styles.amount}>{money(bill.amount)}</Text>
+                <Text style={styles.muted}>Mã #{bill.code}</Text>
+            </View>
+
+            <Text style={styles.heading}>Chọn phương thức</Text>
+            {methods.map((item) => (
+                <Pressable
+                    key={item.id}
+                    accessibilityRole="radio"
+                    accessibilityState={{ checked: method === item.id }}
+                    onPress={() => setMethod(item.id)}
+                    style={[styles.card, styles.row, method === item.id && { borderColor: colors.primary, borderWidth: 2 }]}
+                >
+                    <IconCircle icon={item.id === "VIETQR" ? "qr-code-outline" : "wallet-outline"} />
+                    <View style={styles.flex}>
+                        <Text style={styles.bold}>{methodName[item.id]}</Text>
+                        <Text style={styles.muted}>{item.note}</Text>
+                    </View>
+                    <Ionicons name={method === item.id ? "radio-button-on" : "radio-button-off"} size={22} color={colors.primary} />
+                </Pressable>
+            ))}
+
+            <View style={[styles.card, styles.between]}>
+                <Text style={styles.bold}>Tổng thanh toán</Text>
+                <Text style={styles.heading}>{money(bill.amount)}</Text>
+            </View>
+            <AppButton title="Tiếp tục thanh toán" onPress={() => onContinue(method)} />
+        </Page>
+    );
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx
new file mode 100644
index 0000000..72753c4
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/QrScreen.tsx
@@ -0,0 +1,92 @@
+import { useEffect, useState } from "react";
+import { Linking, Pressable, Text, View } from "react-native";
+import QRCode from "react-native-qrcode-svg";
+import { useMutation, useQuery } from "@tanstack/react-query";
+
+import AppButton from "../../../src/shared/components/AppButton";
+import { env } from "../../../src/shared/config/env";
+import { colors } from "../../../src/shared/theme";
+import { ErrorCard, Loading, methodName, money, Page, styles } from "../components/ui";
+import { useRefreshPayment } from "../hooks/usePayment";
+import { checkPaid, expirePayment, finishMockPayment, startPayment } from "../services/payment.service";
+import type { Bill, Method, TxStatus } from "../types/payment";
+
+type Props = { bill: Bill; method: Method; onBack: () => void; onDone: (status: TxStatus) => void };
+
+export default function QrScreen({ bill, method, onBack, onDone }: Props) {
+    const refresh = useRefreshPayment();
+    const [now, setNow] = useState(() => Date.now());
+    const payment = useQuery({
+        queryKey: ["qr", bill.id, method],
+        queryFn: () => startPayment(bill, method),
+        staleTime: 0,
+        gcTime: 0,
+        refetchOnWindowFocus: false,
+        refetchOnReconnect: false,
+    });
+    const info = payment.data;
+
+    useEffect(() => {
+        const timer = setInterval(() => setNow(Date.now()), 1000);
+        return () => clearInterval(timer);
+    }, []);
+
+    const finish = (status: TxStatus) => {
+        refresh();
+        if (status !== "PENDING") onDone(status);
+    };
+    const check = useMutation({ mutationFn: () => checkPaid(bill), onSuccess: finish });
+    const simulate = useMutation({
+        mutationFn: (status: "SUCCESS" | "FAILED") => finishMockPayment(bill, info!.payment_ref, status),
+        onSuccess: finish,
+    });
+
+    const left = info ? Math.max(0, Math.ceil((Date.parse(info.expires_at) - now) / 1000)) : null;
+
+    const expire = () => {
+        if (!info) return;
+        expirePayment(bill, info.payment_ref);
+        refresh();
+        onDone("EXPIRED");
+    };
+
+    useEffect(() => {
+        if (left === 0) expire();
+    }, [left]);
+
+    const url = info?.pay_url?.startsWith("https://") ? info.pay_url : null;
+    const clock = left === null ? "" : `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;
+
+    return (
+        <Page title="Quét mã thanh toán" onBack={onBack}>
+            {payment.isPending ? <Loading /> : payment.isError || !info ? (
+                <ErrorCard error={payment.error} onRetry={payment.refetch} />
+            ) : (
+                <>
+                    <View style={[styles.card, styles.center]}>
+                        <Text style={{ color: colors.warning, fontWeight: "600" }}>Đang chờ thanh toán</Text>
+                        <Text style={styles.amount}>{money(bill.amount)}</Text>
+                        <Text style={styles.muted}>{methodName[method]}, #{bill.code}</Text>
+                        {info.qr_content ? <QRCode value={info.qr_content} size={200} quietZone={8} /> : null}
+                        {env.dataMode === "mock" && <Text style={styles.muted}>QR mẫu, không dùng để chuyển tiền</Text>}
+                        <Text style={styles.bold}>Mã hết hạn sau {clock}</Text>
+                    </View>
+                    {check.isError && <ErrorCard error={check.error} onRetry={() => check.mutate()} />}
+                    {url && <AppButton title="Mở trang thanh toán" onPress={() => Linking.openURL(url)} />}
+                    {env.dataMode === "api" ? (
+                        <AppButton title="Kiểm tra trạng thái" loading={check.isPending} onPress={() => check.mutate()} />
+                    ) : (
+                        <>
+                            <AppButton title="Giả lập thành công" loading={simulate.isPending} onPress={() => simulate.mutate("SUCCESS")} />
+                            <AppButton title="Giả lập thất bại" disabled={simulate.isPending} onPress={() => simulate.mutate("FAILED")} />
+                            <AppButton title="Giả lập hết hạn" disabled={simulate.isPending} onPress={expire} />
+                        </>
+                    )}
+                    <Pressable accessibilityRole="button" onPress={onBack}>
+                        <Text style={styles.link}>Đổi phương thức</Text>
+                    </Pressable>
+                </>
+            )}
+        </Page>
+    );
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/ResultScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/ResultScreen.tsx
new file mode 100644
index 0000000..bb72cc8
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/ResultScreen.tsx
@@ -0,0 +1,30 @@
+import { Pressable, Text, View } from "react-native";
+import Ionicons from "@expo/vector-icons/Ionicons";
+
+import AppButton from "../../../src/shared/components/AppButton";
+import { money, Page, statusInfo, styles } from "../components/ui";
+import type { Bill, TxStatus } from "../types/payment";
+
+type Props = { bill: Bill; status: TxStatus; onHome: () => void; onRetry: () => void; onHistory: () => void };
+
+export default function ResultScreen({ bill, status, onHome, onRetry, onHistory }: Props) {
+    const ok = status === "SUCCESS";
+    const title = ok ? "Đã thanh toán" : status === "EXPIRED" ? "Mã đã hết hạn" : "Thanh toán thất bại";
+
+    return (
+        <Page title="Kết quả">
+            <View style={[styles.card, styles.center]}>
+                <Ionicons name={statusInfo[status].icon} size={88} color={statusInfo[status].color} />
+                <Text style={styles.heading}>{title}</Text>
+                <Text style={styles.amount}>{money(bill.amount)}</Text>
+                <Text style={styles.muted}>{bill.title}, #{bill.code}</Text>
+                {ok && bill.kind === "PRINT" && <Text style={styles.muted}>Lệnh in đã sẵn sàng để nhả tại máy.</Text>}
+            </View>
+            {!ok && <AppButton title={status === "EXPIRED" ? "Tạo mã mới" : "Thử lại"} onPress={onRetry} />}
+            <AppButton title="Về trang Ví" onPress={onHome} />
+            <Pressable accessibilityRole="button" onPress={onHistory}>
+                <Text style={styles.link}>Xem lịch sử giao dịch</Text>
+            </Pressable>
+        </Page>
+    );
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx
new file mode 100644
index 0000000..a4e7ff1
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/WalletHomeScreen.tsx
@@ -0,0 +1,74 @@
+import { Pressable, Text, View } from "react-native";
+
+import { useFreeQuota } from "../../../02-in-an/hooks/usePrinting";
+import { colors, radius, spacing } from "../../../src/shared/theme";
+import { ErrorCard, IconButton, IconCircle, Loading, money, Page, styles, TxRow } from "../components/ui";
+import { useBills, useHistory, useNotices } from "../hooks/usePayment";
+import type { Bill } from "../types/payment";
+
+type Props = { onPay: (bill: Bill) => void; onHistory: () => void; onNotices: () => void };
+
+export default function WalletHomeScreen({ onPay, onHistory, onNotices }: Props) {
+    const quota = useFreeQuota();
+    const bills = useBills();
+    const history = useHistory();
+    const notices = useNotices();
+    const unread = notices.data?.filter((n) => !n.read).length;
+    const percent = quota.data?.granted ? Math.round((quota.data.remaining / quota.data.granted) * 100) : 0;
+    const total = bills.data?.reduce((sum, b) => sum + b.amount, 0) ?? 0;
+    const white = { color: colors.surface };
+
+    return (
+        <Page
+            title="Ví"
+            right={
+                <>
+                    <IconButton icon="notifications-outline" label="Thông báo" badge={unread} onPress={onNotices} />
+                    <IconButton icon="time-outline" label="Lịch sử giao dịch" onPress={onHistory} />
+                </>
+            }
+        >
+            {quota.isPending ? <Loading /> : quota.isError ? <ErrorCard error={quota.error} onRetry={quota.refetch} /> : (
+                <View style={[styles.card, { backgroundColor: colors.primary }]}>
+                    <Text style={white}>Tờ in miễn phí còn lại</Text>
+                    <Text style={[styles.amount, white]}>{quota.data.remaining} / {quota.data.granted} tờ</Text>
+                    <View style={{ height: 8, borderRadius: radius.full, backgroundColor: colors.primaryDark }}>
+                        <View style={{ height: 8, borderRadius: radius.full, width: `${percent}%`, backgroundColor: colors.primaryLight }} />
+                    </View>
+                    <Text style={white}>Đã dùng {quota.data.used}, đang giữ {quota.data.held}</Text>
+                </View>
+            )}
+
+            {bills.isPending ? <Loading /> : bills.isError ? <ErrorCard error={bills.error} onRetry={bills.refetch} /> : (
+                <>
+                    <View style={[styles.card, styles.between]}>
+                        <Text style={styles.heading}>Cần thanh toán</Text>
+                        <Text style={[styles.heading, { color: colors.accent }]}>{money(total)}</Text>
+                    </View>
+                    {bills.data.length === 0 && <Text style={styles.muted}>Bạn không còn khoản nào cần trả.</Text>}
+                    {bills.data.map((bill) => (
+                        <View key={bill.id} style={[styles.card, styles.row]}>
+                            <IconCircle icon={bill.kind === "PRINT" ? "print-outline" : "book-outline"} />
+                            <View style={styles.flex}>
+                                <Text style={styles.bold}>{bill.title}</Text>
+                                <Text style={styles.muted} numberOfLines={1}>{bill.detail}</Text>
+                                <Text style={styles.bold}>{money(bill.amount)}</Text>
+                            </View>
+                            <Pressable accessibilityRole="button" onPress={() => onPay(bill)} style={{ borderWidth: 1, borderColor: colors.primary, borderRadius: radius.full, paddingHorizontal: spacing.md }}>
+                                <Text style={styles.link}>Thanh toán</Text>
+                            </Pressable>
+                        </View>
+                    ))}
+                </>
+            )}
+
+            <View style={styles.between}>
+                <Text style={styles.heading}>Giao dịch gần đây</Text>
+                <Pressable accessibilityRole="button" onPress={onHistory}>
+                    <Text style={styles.link}>Xem tất cả</Text>
+                </Pressable>
+            </View>
+            {history.isError ? <ErrorCard error={history.error} onRetry={history.refetch} /> : history.data?.slice(0, 3).map((tx) => <TxRow key={tx.id} tx={tx} />)}
+        </Page>
+    );
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/screens/WalletScreen.tsx b/fe1-android/03-vi-tai-khoan/payment/screens/WalletScreen.tsx
new file mode 100644
index 0000000..9f2dabe
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/screens/WalletScreen.tsx
@@ -0,0 +1,67 @@
+import { useEffect, useState } from "react";
+import { BackHandler } from "react-native";
+
+import type { Bill, Method, TxStatus } from "../types/payment";
+import HistoryScreen from "./HistoryScreen";
+import NotificationScreen from "./NotificationScreen";
+import PaymentScreen from "./PaymentScreen";
+import QrScreen from "./QrScreen";
+import ResultScreen from "./ResultScreen";
+import WalletHomeScreen from "./WalletHomeScreen";
+
+type View =
+    | { name: "home" | "history" | "notices" }
+    | { name: "pay"; bill: Bill }
+    | { name: "qr"; bill: Bill; method: Method }
+    | { name: "result"; bill: Bill; status: TxStatus };
+
+export default function WalletScreen() {
+    const [view, setView] = useState<View>({ name: "home" });
+    const home = () => setView({ name: "home" });
+
+    // Nút Back của Android quay về trang Ví
+    useEffect(() => {
+        const sub = BackHandler.addEventListener("hardwareBackPress", () => {
+            if (view.name === "home") return false;
+            setView({ name: "home" });
+            return true;
+        });
+        return () => sub.remove();
+    }, [view.name]);
+
+    switch (view.name) {
+        case "history":
+            return <HistoryScreen onBack={home} />;
+        case "notices":
+            return <NotificationScreen onBack={home} />;
+        case "pay":
+            return <PaymentScreen bill={view.bill} onBack={home} onContinue={(method) => setView({ name: "qr", bill: view.bill, method })} />;
+        case "qr":
+            return (
+                <QrScreen
+                    bill={view.bill}
+                    method={view.method}
+                    onBack={() => setView({ name: "pay", bill: view.bill })}
+                    onDone={(status) => setView({ name: "result", bill: view.bill, status })}
+                />
+            );
+        case "result":
+            return (
+                <ResultScreen
+                    bill={view.bill}
+                    status={view.status}
+                    onHome={home}
+                    onRetry={() => setView({ name: "pay", bill: view.bill })}
+                    onHistory={() => setView({ name: "history" })}
+                />
+            );
+        default:
+            return (
+                <WalletHomeScreen
+                    onPay={(bill) => setView({ name: "pay", bill })}
+                    onHistory={() => setView({ name: "history" })}
+                    onNotices={() => setView({ name: "notices" })}
+                />
+            );
+    }
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/services/notification.service.ts b/fe1-android/03-vi-tai-khoan/payment/services/notification.service.ts
new file mode 100644
index 0000000..ccb1dc0
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/services/notification.service.ts
@@ -0,0 +1,19 @@
+import { env } from "../../../src/shared/config/env";
+import { mockStore } from "../mocks/payment.mock";
+import type { Notice } from "../types/payment";
+
+function requireMock() {
+    if (env.dataMode === "api") {
+        throw new Error("Chưa có API thông báo");
+    }
+}
+
+export async function getNotices(): Promise<Notice[]> {
+    requireMock();
+    return [...mockStore.notices];
+}
+
+export async function markRead(id: string) {
+    requireMock();
+    mockStore.notices = mockStore.notices.map((n) => (n.id === id ? { ...n, read: true } : n));
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/services/payment.service.ts b/fe1-android/03-vi-tai-khoan/payment/services/payment.service.ts
new file mode 100644
index 0000000..f86d2d7
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/services/payment.service.ts
@@ -0,0 +1,138 @@
+import api from "../../../src/shared/api/client";
+import { env } from "../../../src/shared/config/env";
+import { mockPayJobSuccess } from "../../../02-in-an/mocks/printing.mock";
+import { getMyPrintJobs, getPrintJobDetail } from "../../../02-in-an/services/printing.service";
+import { mockStore } from "../mocks/payment.mock";
+import type { Bill, Method, PaymentInfo, Transaction, TxStatus } from "../types/payment";
+
+type Fine = { id: string; amount: number; status: string; title_name?: string | null };
+
+const isMock = () => env.dataMode === "mock";
+// Khoản đang chờ: mở lại thì dùng lại mã cũ, không tạo thanh toán thứ hai
+const pending = new Map<string, { method: Method; info: PaymentInfo }>();
+const idemKeys = new Map<string, string>();
+
+async function getFineBills(): Promise<Bill[]> {
+    if (isMock()) {
+        return [...mockStore.fines];
+    }
+    const res = await api.get<Fine[]>("/me/fines", { params: { status: "UNPAID" } });
+    return res.data.map((fine) => ({
+        id: fine.id,
+        kind: "FINE",
+        code: fine.id.slice(0, 8),
+        title: "Phạt thư viện",
+        detail: fine.title_name ?? "",
+        amount: fine.amount,
+    }));
+}
+
+export async function getBills(): Promise<Bill[]> {
+    const [jobs, fines] = await Promise.all([getMyPrintJobs("AWAITING_PAYMENT"), getFineBills()]);
+    const prints: Bill[] = jobs.map((job) => ({
+        id: job.id,
+        kind: "PRINT",
+        code: job.code,
+        title: "Phí in tài liệu",
+        detail: job.original_name ?? job.code,
+        amount: job.amount_held,
+    }));
+    return [...prints, ...fines];
+}
+
+export async function getHistory(): Promise<Transaction[]> {
+    if (!isMock()) {
+        throw new Error("Chưa có API lịch sử giao dịch");
+    }
+    return [...mockStore.history];
+}
+
+function setMockStatus(ref: string, status: TxStatus) {
+    mockStore.history = mockStore.history.map((tx) => (tx.id === ref ? { ...tx, status } : tx));
+}
+
+export async function startPayment(bill: Bill, method: Method): Promise<PaymentInfo> {
+    const old = pending.get(bill.id);
+    if (old && Date.parse(old.info.expires_at) > Date.now()) {
+        if (old.method === method || !isMock()) {
+            return old.info;
+        }
+        setMockStatus(old.info.payment_ref, "FAILED");
+    }
+
+    let info: PaymentInfo;
+    if (isMock()) {
+        const ref = `GD-${Date.now()}`;
+        info = {
+            payment_ref: ref,
+            pay_url: null,
+            qr_content: `MOCK|${method}|${bill.code}|${bill.amount}`,
+            expires_at: new Date(Date.now() + 5 * 60000).toISOString(),
+        };
+        mockStore.history = [
+            { id: ref, kind: bill.kind, title: bill.title, amount: bill.amount, method, status: "PENDING", at: new Date().toISOString() },
+            ...mockStore.history,
+        ];
+    } else if (bill.kind === "FINE") {
+        const key = idemKeys.get(bill.id) ?? `${bill.id}-${Date.now().toString(36)}`;
+        idemKeys.set(bill.id, key);
+        const res = await api.post<{ payment: PaymentInfo | null }>(`/fines/${bill.id}/pay`, undefined, {
+            headers: { "Idempotency-Key": key },
+        });
+        if (!res.data.payment) {
+            throw new Error("Server chưa trả thông tin thanh toán");
+        }
+        info = res.data.payment;
+    } else {
+        const job = await getPrintJobDetail(bill.id);
+        if (!job.payment) {
+            throw new Error("Server chưa trả thông tin thanh toán");
+        }
+        info = job.payment;
+    }
+
+    pending.set(bill.id, { method, info });
+    return info;
+}
+
+export function expirePayment(bill: Bill, ref: string) {
+    pending.delete(bill.id);
+    idemKeys.delete(bill.id);
+    if (isMock()) {
+        setMockStatus(ref, "EXPIRED");
+    }
+}
+
+export async function checkPaid(bill: Bill): Promise<TxStatus> {
+    if (isMock()) {
+        return "PENDING";
+    }
+    if (bill.kind === "FINE") {
+        const res = await api.get<Fine[]>("/me/fines");
+        return res.data.some((f) => f.id === bill.id && f.status === "PAID") ? "SUCCESS" : "PENDING";
+    }
+    const job = await getPrintJobDetail(bill.id);
+    return job.status !== "AWAITING_PAYMENT" && job.amount_paid > 0 ? "SUCCESS" : "PENDING";
+}
+
+// Chỉ dùng ở mode mock để giả lập kết quả từ cổng thanh toán
+export async function finishMockPayment(bill: Bill, ref: string, status: "SUCCESS" | "FAILED"): Promise<TxStatus> {
+    if (!isMock()) {
+        throw new Error("Chỉ giả lập được ở mode mock");
+    }
+    pending.delete(bill.id);
+    setMockStatus(ref, status);
+
+    if (status === "SUCCESS") {
+        if (bill.kind === "PRINT") {
+            mockPayJobSuccess(bill.id);
+        } else {
+            mockStore.fines = mockStore.fines.filter((fine) => fine.id !== bill.id);
+        }
+        mockStore.notices = [
+            { id: ref, title: "Thanh toán thành công", body: `${bill.title} (${bill.code})`, read: false, at: new Date().toISOString() },
+            ...mockStore.notices,
+        ];
+    }
+    return status;
+}
diff --git a/fe1-android/03-vi-tai-khoan/payment/types/payment.ts b/fe1-android/03-vi-tai-khoan/payment/types/payment.ts
new file mode 100644
index 0000000..03d4824
--- /dev/null
+++ b/fe1-android/03-vi-tai-khoan/payment/types/payment.ts
@@ -0,0 +1,19 @@
+export type Method = "VIETQR" | "MOMO";
+export type TxStatus = "PENDING" | "SUCCESS" | "FAILED" | "EXPIRED";
+export type BillKind = "PRINT" | "FINE";
+
+export type Bill = { id: string; kind: BillKind; code: string; title: string; detail: string; amount: number };
+
+export type Transaction = {
+    id: string;
+    kind: BillKind;
+    title: string;
+    amount: number;
+    method: Method;
+    status: TxStatus;
+    at: string;
+};
+
+export type PaymentInfo = { payment_ref: string; pay_url: string | null; qr_content: string | null; expires_at: string };
+
+export type Notice = { id: string; title: string; body: string; read: boolean; at: string };
diff --git a/fe1-android/03-vi-tai-khoan/screens/WalletScreen.tsx b/fe1-android/03-vi-tai-khoan/screens/WalletScreen.tsx
deleted file mode 100644
index 413782e..0000000
--- a/fe1-android/03-vi-tai-khoan/screens/WalletScreen.tsx
+++ /dev/null
@@ -1,211 +0,0 @@
-import { useState } from "react";
-import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
-import { SafeAreaView } from "react-native-safe-area-context";
-
-import AppButton from "../../src/shared/components/AppButton";
-import { env } from "../../src/shared/config/env";
-import { colors, fontSize, radius, spacing } from "../../src/shared/theme";
-import FinePaymentCard from "../components/FinePaymentCard";
-import NotificationList from "../components/NotificationList";
-import { useMockPayment, useOverview } from "../hooks/useWallet";
-import { Bill, Method } from "../services/payment";
-
-const money = (value: number) => `${value.toLocaleString("vi-VN")} ₫`;
-const methodName = { MOMO: "MoMo", VIETQR: "VietQR" };
-const statusInfo = {
-    PENDING: { label: "Đang chờ", color: colors.warning },
-    SUCCESS: { label: "Thành công", color: colors.success },
-    FAILED: { label: "Thất bại", color: colors.error },
-    EXPIRED: { label: "Hết hạn", color: colors.error },
-};
-
-function Line({ label, value }: { label: string; value: string }) {
-    return (
-        <View style={styles.line}>
-            <Text style={styles.muted}>{label}</Text>
-            <Text style={styles.bold}>{value}</Text>
-        </View>
-    );
-}
-
-export default function WalletScreen() {
-    const overview = useOverview();
-    const [bill, setBill] = useState<Bill | null>(null);
-    const [method, setMethod] = useState<Method>("MOMO");
-    const [waiting, setWaiting] = useState(false);
-    const payment = useMockPayment();
-
-
-    const close = () => {
-        setBill(null);
-        setWaiting(false);
-        payment.reset();
-    };
-
-    const renderContent = () => {
-        if (overview.isPending) {
-            return <ActivityIndicator size="large" color={colors.primary} />;
-        }
-
-        if (overview.isError) {
-            return (
-                <View style={styles.card}>
-                    <Text style={styles.error}>{overview.error.message}</Text>
-                    <AppButton title="Thử lại" onPress={() => overview.refetch()} />
-                </View>
-            );
-        }
-
-        if (bill && env.dataMode === "api") {
-            return <FinePaymentCard bill={bill} onClose={close} />;
-        }
-
-        // Kết quả thanh toán
-        if (bill && payment.data) {
-            const ok = payment.data === "SUCCESS";
-            return (
-                <View style={[styles.card, styles.center]}>
-                    <View style={[styles.circle, { backgroundColor: ok ? colors.success : colors.error }]}>
-                        <Text style={styles.circleText}>{ok ? "✓" : "✕"}</Text>
-                    </View>
-                    <Text style={styles.heading}>{ok ? "Đã thanh toán" : payment.data === "EXPIRED" ? "Mã đã hết hạn" : "Thanh toán thất bại"}</Text>
-                    <Text style={styles.amount}>{money(bill.amount)}</Text>
-                    <Text style={styles.muted}>{bill.title}</Text>
-                    <View style={styles.full}>
-                        {!ok && <AppButton title={payment.data === "EXPIRED" ? "Tạo mã mới" : "Thử lại"} onPress={() => payment.reset()} />}
-                        <AppButton title="Về trang Ví" onPress={close} />
-                    </View>
-                </View>
-            );
-        }
-
-        // Chờ thanh toán
-        if (bill && waiting) {
-            const send = (status: "SUCCESS" | "FAILED" | "EXPIRED") => payment.mutate({ bill, method, status });
-            return (
-                <View style={[styles.card, styles.center]}>
-                    <Text style={styles.amount}>{money(bill.amount)}</Text>
-                    <View style={styles.qr}>
-                        <Text style={styles.muted}>QR mẫu {methodName[method]}</Text>
-                    </View>
-                    <Text style={styles.pending}>Đang chờ thanh toán</Text>
-                    {payment.isError && <Text style={styles.error}>{payment.error.message}</Text>}
-                    <View style={styles.full}>
-                        <AppButton title="Giả lập thành công" loading={payment.isPending} onPress={() => send("SUCCESS")} />
-                        <AppButton title="Giả lập thất bại" disabled={payment.isPending} onPress={() => send("FAILED")} />
-                        <AppButton title="Giả lập hết hạn" disabled={payment.isPending} onPress={() => send("EXPIRED")} />
-                        <AppButton title="Quay lại" disabled={payment.isPending} onPress={close} />
-                    </View>
-                </View>
-            );
-        }
-
-        // Chọn cách trả
-        if (bill) {
-            return (
-                <>
-                    <View style={[styles.card, styles.center]}>
-                        <Text style={styles.muted}>{bill.title}</Text>
-                        <Text style={styles.amount}>{money(bill.amount)}</Text>
-                        <Text style={styles.muted}>{bill.note}</Text>
-                    </View>
-                    <Text style={styles.heading}>Chọn cách trả</Text>
-                    {(["MOMO", "VIETQR"] as const).map((item) => (
-                        <Pressable
-                            key={item}
-                            accessibilityRole="radio"
-                            accessibilityState={{ checked: method === item }}
-                            onPress={() => setMethod(item)}
-                            style={[styles.card, method === item && styles.selected]}
-                        >
-                            <Text style={styles.bold}>{methodName[item]}</Text>
-                        </Pressable>
-                    ))}
-                    <AppButton title={`Trả ${money(bill.amount)}`} onPress={() => setWaiting(true)} />
-                    <AppButton title="Quay lại" onPress={close} />
-                </>
-            );
-        }
-
-        const { bills, history, quota } = overview.data;
-        return (
-            <>
-                <NotificationList />
-
-                <View style={styles.card}>
-                    <Text style={styles.heading}>Hạn mức in tháng này</Text>
-                    <Line label="Được cấp" value={`${quota.granted} trang`} />
-                    <Line label="Đã dùng" value={`${quota.used} trang`} />
-                    <Line label="Đang giữ" value={`${quota.held} trang`} />
-                </View>
-
-                <Text style={styles.heading}>Cần thanh toán</Text>
-                {bills.length === 0 && <Text style={styles.muted}>Bạn không còn khoản nào cần trả.</Text>}
-                {bills.map((item) => (
-                    <View key={item.id} style={styles.card}>
-                        <Line label={item.title} value={money(item.amount)} />
-                        <AppButton title="Thanh toán" onPress={() => setBill(item)} />
-                    </View>
-                ))}
-
-                <Text style={styles.heading}>Lịch sử giao dịch</Text>
-                {history.length === 0 && <Text style={styles.muted}>
-                    {env.dataMode === "api" ? "Chưa có API lịch sử giao dịch." : "Chưa có giao dịch."}
-                </Text>}
-                {history.map((item) => (
-                    <View key={item.id} style={styles.card}>
-                        <Line label={item.title} value={money(item.amount)} />
-                        <Text style={{ color: statusInfo[item.status].color }}>
-                            {methodName[item.method]}, {statusInfo[item.status].label.toLowerCase()}
-                        </Text>
-                    </View>
-                ))}
-            </>
-        );
-    };
-
-    return (
-        <SafeAreaView style={styles.container} edges={["top"]}>
-            <ScrollView contentContainerStyle={styles.content}>
-                <Text style={styles.title}>Ví</Text>
-                {renderContent()}
-            </ScrollView>
-        </SafeAreaView>
-    );
-}
-
-const styles = StyleSheet.create({
-    container: { flex: 1, backgroundColor: colors.background },
-    content: { padding: spacing.md, gap: spacing.md },
-    title: { fontSize: fontSize.title, fontWeight: "bold", color: colors.primary },
-    heading: { fontSize: fontSize.lg, fontWeight: "bold", color: colors.text },
-    card: {
-        backgroundColor: colors.surface,
-        borderRadius: radius.lg,
-        borderWidth: 2,
-        borderColor: colors.border,
-        padding: spacing.md,
-        gap: spacing.sm,
-    },
-    selected: { borderColor: colors.primary, backgroundColor: colors.primaryLight },
-    center: { alignItems: "center" },
-    full: { alignSelf: "stretch", gap: spacing.sm },
-    line: { flexDirection: "row", justifyContent: "space-between", gap: spacing.md },
-    muted: { color: colors.textSecondary, flexShrink: 1 },
-    bold: { color: colors.text, fontWeight: "600" },
-    amount: { fontSize: fontSize.hero, fontWeight: "bold", color: colors.text },
-    pending: { color: colors.warning, fontWeight: "600" },
-    error: { color: colors.error },
-    circle: { width: 72, height: 72, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
-    circleText: { color: colors.surface, fontSize: fontSize.hero, fontWeight: "bold" },
-    qr: {
-        width: 200,
-        height: 200,
-        borderWidth: 2,
-        borderStyle: "dashed",
-        borderColor: colors.textSecondary,
-        borderRadius: radius.md,
-        alignItems: "center",
-        justifyContent: "center",
-    },
-});
diff --git a/fe1-android/03-vi-tai-khoan/services/notification.ts b/fe1-android/03-vi-tai-khoan/services/notification.ts
deleted file mode 100644
index a043125..0000000
--- a/fe1-android/03-vi-tai-khoan/services/notification.ts
+++ /dev/null
@@ -1,27 +0,0 @@
-import { env } from "../../src/shared/config/env";
-
-export type Notice = { id: string; title: string; body: string; read: boolean };
-
-// Dữ liệu mẫu, chờ BE2 chốt API thông báo
-let notices: Notice[] = [
-    { id: "1", title: "Sách sắp đến hạn", body: "Còn 3 ngày để trả sách.", read: false },
-    { id: "2", title: "Đến hạn ngày mai", body: "Còn 1 ngày để trả sách.", read: false },
-    { id: "3", title: "Sách quá hạn", body: "Bạn có khoản phạt cần thanh toán.", read: false },
-    { id: "4", title: "Lệnh in #IN-0198", body: "Thanh toán thành công.", read: true },
-];
-
-function requireMock() {
-    if (env.dataMode === "api") {
-        throw new Error("Chưa có API thông báo từ Backend");
-    }
-}
-
-export async function getNotices(): Promise<Notice[]> {
-    requireMock();
-    return notices;
-}
-
-export async function markRead(id: string) {
-    requireMock();
-    notices = notices.map((item) => (item.id === id ? { ...item, read: true } : item));
-}
diff --git a/fe1-android/03-vi-tai-khoan/services/payment.ts b/fe1-android/03-vi-tai-khoan/services/payment.ts
deleted file mode 100644
index 8c3c444..0000000
--- a/fe1-android/03-vi-tai-khoan/services/payment.ts
+++ /dev/null
@@ -1,128 +0,0 @@
-import api from "../../src/shared/api/client";
-import { env } from "../../src/shared/config/env";
-
-export type Method = "MOMO" | "VIETQR";
-export type Status = "PENDING" | "SUCCESS" | "FAILED" | "EXPIRED";
-
-export type Bill = { id: string; title: string; note: string; amount: number };
-export type Transaction = {
-    id: string;
-    title: string;
-    amount: number;
-    method: Method;
-    status: Status;
-};
-export type Overview = {
-    bills: Bill[];
-    history: Transaction[];
-    quota: { granted: number; used: number; held: number };
-};
-
-// Dữ liệu mẫu, chỉ dùng khi EXPO_PUBLIC_DATA_MODE=mock
-let data: Overview = {
-    bills: [
-        { id: "IN-0241", title: "Phí in BaoCao_MMT.pdf", note: "12 trang, 2 bản", amount: 12000 },
-        { id: "PH-0032", title: "Phạt trả sách trễ", note: "Quá hạn 3 ngày", amount: 6000 },
-    ],
-    history: [
-        { id: "GD-1", title: "Phí in #IN-0198", amount: 4000, method: "MOMO", status: "SUCCESS" },
-    ],
-    quota: { granted: 50, used: 18, held: 6 },
-};
-
-const wait = () => new Promise((resolve) => setTimeout(resolve, 600));
-
-function requireMock() {
-    if (env.dataMode === "api") {
-        throw new Error("Chưa có API thanh toán từ Backend");
-    }
-}
-
-type Fine = { id: string; amount: number; status: string; title_name?: string | null; due_date?: string | null };
-
-export type FinePayment = {
-    payment_ref: string;
-    pay_url: string | null;
-    qr_content: string | null;
-    expires_at: string;
-};
-
-// Giữ nguyên key khi thử lại cùng một khoản phạt
-const keys = new Map<string, string>();
-
-function idempotencyKey(id: string) {
-    const key = keys.get(id) ?? `${id}-${Date.now().toString(36)}`;
-    keys.set(id, key);
-    return key;
-}
-
-export async function payFine(id: string): Promise<FinePayment> {
-    const res = await api.post<{ payment: FinePayment | null }>(`/fines/${id}/pay`, undefined, {
-        headers: { "Idempotency-Key": idempotencyKey(id) },
-    });
-    if (!res.data.payment) {
-        throw new Error("Server không trả thông tin thanh toán");
-    }
-    return res.data.payment;
-}
-
-export function forgetPaymentKey(id: string) {
-    keys.delete(id);
-}
-
-export async function isFinePaid(id: string) {
-    const res = await api.get<Fine[]>("/me/fines");
-    return res.data.some((fine) => fine.id === id && fine.status === "PAID");
-}
-
-async function getApiOverview(): Promise<Overview> {
-    const [fines, quota] = await Promise.all([
-        api.get<Fine[]>("/me/fines", { params: { status: "UNPAID" } }),
-        api.get<Overview["quota"]>("/me/free-quota"),
-    ]);
-
-    return {
-        bills: fines.data.map((fine) => ({
-            id: fine.id,
-            title: fine.title_name ? `Phạt: ${fine.title_name}` : "Khoản phạt",
-            note: fine.due_date ? `Hạn trả ${new Date(fine.due_date).toLocaleDateString("vi-VN")}` : "",
-            amount: fine.amount,
-        })),
-        history: [],
-        quota: quota.data,
-    };
-}
-
-export async function getOverview(): Promise<Overview> {
-    if (env.dataMode === "api") {
-        return getApiOverview();
-    }
-    await wait();
-    return data;
-}
-
-export async function finishMockPayment(input: {
-    bill: Bill;
-    method: Method;
-    status: "SUCCESS" | "FAILED" | "EXPIRED";
-}) {
-    requireMock();
-    await wait();
-
-    const { bill, method, status } = input;
-
-    if (!data.bills.some((item) => item.id === bill.id)) {
-        throw new Error("Khoản này đã được thanh toán");
-    }
-
-    data = {
-        ...data,
-        bills: status === "SUCCESS" ? data.bills.filter((item) => item.id !== bill.id) : data.bills,
-        history: [
-            { id: `GD-${Date.now()}`, title: bill.title, amount: bill.amount, method, status },
-            ...data.history,
-        ],
-    };
-
-    return status;
-}
diff --git a/fe1-android/src/app/(tabs)/wallet.tsx b/fe1-android/src/app/(tabs)/wallet.tsx
index e2069a3..4f2d778 100644
--- a/fe1-android/src/app/(tabs)/wallet.tsx
+++ b/fe1-android/src/app/(tabs)/wallet.tsx
@@ -1 +1 @@
-export { default } from "../../../03-vi-tai-khoan/screens/WalletScreen";
+export { default } from "../../../03-vi-tai-khoan/payment/screens/WalletScreen";
TV4PATCH
git apply --index /tmp/tv4.patch
(cd fe1-android && npm ci && npx tsc --noEmit)
git rm -q tv4.sh
git commit -qm "feat(payment): giao diện Ví mới, tách màn hình, mock, types"
git push
echo "XONG: đã đẩy lên GitHub"
