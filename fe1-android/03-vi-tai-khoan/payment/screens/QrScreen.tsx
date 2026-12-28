import { useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useMutation, useQuery } from "@tanstack/react-query";

import { env } from "../../../src/shared/config/env";
import Ionicons from "@expo/vector-icons/Ionicons";

import { colors } from "../components/palette";
import { Button, ErrorCard, Loading, methodName, money, Page, styles } from "../components/ui";
import { useRefreshPayment } from "../hooks/usePayment";
import { checkPaid, expirePayment, finishMockPayment, startPayment } from "../services/payment.service";
import type { Bill, Method, TxStatus } from "../types/payment";

type Props = { bill: Bill; method: Method; onBack: () => void; onDone: (status: TxStatus) => void };

const corners = [
    { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 10 },
    { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 10 },
    { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 10 },
    { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 10 },
];

export default function QrScreen({ bill, method, onBack, onDone }: Props) {
    const refresh = useRefreshPayment();
    const [now, setNow] = useState(() => Date.now());
    const payment = useQuery({
        queryKey: ["qr", bill.id, method],
        queryFn: () => startPayment(bill, method),
        staleTime: 0,
        gcTime: 0,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
    });
    const info = payment.data;

    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, []);

    const finish = (status: TxStatus) => {
        refresh();
        if (status !== "PENDING") onDone(status);
    };
    const check = useMutation({ mutationFn: () => checkPaid(bill), onSuccess: finish });
    const simulate = useMutation({
        mutationFn: (status: "SUCCESS" | "FAILED") => finishMockPayment(bill, info!.payment_ref, status),
        onSuccess: finish,
    });

    const left = info ? Math.max(0, Math.ceil((Date.parse(info.expires_at) - now) / 1000)) : null;

    const expire = () => {
        if (!info) return;
        expirePayment(bill, info.payment_ref);
        refresh();
        onDone("EXPIRED");
    };

    useEffect(() => {
        if (left === 0) expire();
    }, [left]);

    const url = info?.pay_url?.startsWith("https://") ? info.pay_url : null;
    const clock = left === null ? "" : `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")}`;

    return (
        <Page title="Quét mã thanh toán" onBack={onBack}>
            {payment.isPending ? <Loading /> : payment.isError || !info ? (
                <ErrorCard error={payment.error} onRetry={payment.refetch} />
            ) : (
                <>
                    <View style={[styles.card, styles.center, { paddingVertical: 20, gap: 12 }]}>
                        <View style={[styles.status, { backgroundColor: colors.warningBg, paddingHorizontal: 14, paddingVertical: 8 }]}>
                            <Ionicons name="time-outline" size={18} color={colors.warning} />
                            <Text style={{ color: colors.warning, fontWeight: "700" }}>Đang chờ thanh toán</Text>
                        </View>
                        <Text style={[styles.amount, { fontSize: 40 }]}>{money(bill.amount)}</Text>
                        <Text style={styles.muted}>{methodName[method]} · #{bill.code}</Text>
                        {info.qr_content ? (
                            <View style={{ padding: 14 }}>
                                {corners.map((corner, i) => (
                                    <View key={i} style={[{ position: "absolute", width: 30, height: 30, borderColor: colors.primary }, corner]} />
                                ))}
                                <QRCode value={info.qr_content} size={200} quietZone={6} />
                            </View>
                        ) : null}
                        {env.dataMode === "mock" && <Text style={[styles.status, styles.muted, { backgroundColor: colors.border }]}>QR mẫu, không dùng để chuyển tiền</Text>}
                        <View style={[styles.status, { backgroundColor: colors.cream, paddingHorizontal: 16, paddingVertical: 10 }]}>
                            <Text style={{ color: colors.accent, fontWeight: "700" }}>Mã hết hạn sau {clock}</Text>
                        </View>
                        <Text style={styles.muted}>{method === "VIETQR" ? "Mở ứng dụng ngân hàng để quét mã" : "Mở ví MoMo để quét mã"}</Text>
                    </View>
                    {check.isError && <ErrorCard error={check.error} onRetry={() => check.mutate()} />}
                    {url && <Button title="Mở trang thanh toán" onPress={() => Linking.openURL(url)} />}
                    <Button title="Kiểm tra trạng thái" outline loading={check.isPending} onPress={() => check.mutate()} />
                    <Pressable accessibilityRole="button" onPress={onBack}>
                        <Text style={styles.link}>Hủy thanh toán</Text>
                    </Pressable>
                    {env.dataMode === "mock" && (
                        <View style={[styles.card, { borderStyle: "dashed" }]}>
                            <Text style={styles.muted}>Chỉ để test (mock)</Text>
                            <Button title="Giả lập thành công" loading={simulate.isPending} onPress={() => simulate.mutate("SUCCESS")} />
                            <Button title="Giả lập thất bại" outline disabled={simulate.isPending} onPress={() => simulate.mutate("FAILED")} />
                            <Button title="Giả lập hết hạn" outline disabled={simulate.isPending} onPress={expire} />
                        </View>
                    )}
                </>
            )}
        </Page>
    );
}
