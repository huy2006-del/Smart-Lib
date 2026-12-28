import { useEffect, useState } from "react";
import { Linking, Pressable, Text, View } from "react-native";
import QRCode from "react-native-qrcode-svg";
import { useMutation, useQuery } from "@tanstack/react-query";

import AppButton from "../../../src/shared/components/AppButton";
import { env } from "../../../src/shared/config/env";
import { colors } from "../../../src/shared/theme";
import { ErrorCard, Loading, methodName, money, Page, styles } from "../components/ui";
import { useRefreshPayment } from "../hooks/usePayment";
import { checkPaid, expirePayment, finishMockPayment, startPayment } from "../services/payment.service";
import type { Bill, Method, TxStatus } from "../types/payment";

type Props = { bill: Bill; method: Method; onBack: () => void; onDone: (status: TxStatus) => void };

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
                    <View style={[styles.card, styles.center]}>
                        <Text style={{ color: colors.warning, fontWeight: "600" }}>Đang chờ thanh toán</Text>
                        <Text style={styles.amount}>{money(bill.amount)}</Text>
                        <Text style={styles.muted}>{methodName[method]}, #{bill.code}</Text>
                        {info.qr_content ? <QRCode value={info.qr_content} size={200} quietZone={8} /> : null}
                        {env.dataMode === "mock" && <Text style={styles.muted}>QR mẫu, không dùng để chuyển tiền</Text>}
                        <Text style={styles.bold}>Mã hết hạn sau {clock}</Text>
                    </View>
                    {check.isError && <ErrorCard error={check.error} onRetry={() => check.mutate()} />}
                    {url && <AppButton title="Mở trang thanh toán" onPress={() => Linking.openURL(url)} />}
                    {env.dataMode === "api" ? (
                        <AppButton title="Kiểm tra trạng thái" loading={check.isPending} onPress={() => check.mutate()} />
                    ) : (
                        <>
                            <AppButton title="Giả lập thành công" loading={simulate.isPending} onPress={() => simulate.mutate("SUCCESS")} />
                            <AppButton title="Giả lập thất bại" disabled={simulate.isPending} onPress={() => simulate.mutate("FAILED")} />
                            <AppButton title="Giả lập hết hạn" disabled={simulate.isPending} onPress={expire} />
                        </>
                    )}
                    <Pressable accessibilityRole="button" onPress={onBack}>
                        <Text style={styles.link}>Đổi phương thức</Text>
                    </Pressable>
                </>
            )}
        </Page>
    );
}
