import { useEffect, useState } from "react";
import { BackHandler } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useBills } from "../hooks/usePayment";

import type { Bill, Method, TxStatus } from "../types/payment";
import HistoryScreen from "./HistoryScreen";
import NotificationScreen from "./NotificationScreen";
import PaymentScreen from "./PaymentScreen";
import QrScreen from "./QrScreen";
import ResultScreen from "./ResultScreen";
import WalletHomeScreen from "./WalletHomeScreen";

type View =
    | { name: "home" | "history" | "notices" }
    | { name: "pay"; bill: Bill }
    | { name: "qr"; bill: Bill; method: Method }
    | { name: "result"; bill: Bill; status: TxStatus };

export default function WalletScreen() {
    const [view, setView] = useState<View>({ name: "home" });
    const home = () => setView({ name: "home" });
    const router = useRouter();
    const params = useLocalSearchParams<{ billId?: string; view?: string }>();
    const bills = useBills();

    // TV2/TV3 gọi: router.push({ pathname: "/wallet", params: { billId } })
    // Header chung gọi: params { view: "notices" }
    useEffect(() => {
        if (params.view === "notices") {
            setView({ name: "notices" });
        } else if (params.billId) {
            if (bills.isFetching || !bills.data) return;
            const bill = bills.data.find((item) => item.id === params.billId);
            setView(bill ? { name: "pay", bill } : { name: "home" });
        } else {
            return;
        }
        router.setParams({ billId: undefined, view: undefined });
    }, [params.billId, params.view, bills.data, bills.isFetching]);

    // Nút Back của Android quay về trang Ví
    useEffect(() => {
        const sub = BackHandler.addEventListener("hardwareBackPress", () => {
            if (view.name === "home") return false;
            setView({ name: "home" });
            return true;
        });
        return () => sub.remove();
    }, [view.name]);

    switch (view.name) {
        case "history":
            return <HistoryScreen onBack={home} />;
        case "notices":
            return <NotificationScreen onBack={home} />;
        case "pay":
            return <PaymentScreen bill={view.bill} onBack={home} onContinue={(method) => setView({ name: "qr", bill: view.bill, method })} />;
        case "qr":
            return (
                <QrScreen
                    bill={view.bill}
                    method={view.method}
                    onBack={() => setView({ name: "pay", bill: view.bill })}
                    onDone={(status) => setView({ name: "result", bill: view.bill, status })}
                />
            );
        case "result":
            return (
                <ResultScreen
                    bill={view.bill}
                    status={view.status}
                    onHome={home}
                    onRetry={() => setView({ name: "pay", bill: view.bill })}
                    onHistory={() => setView({ name: "history" })}
                />
            );
        default:
            return (
                <WalletHomeScreen
                    onPay={(bill) => setView({ name: "pay", bill })}
                    onHistory={() => setView({ name: "history" })}
                />
            );
    }
}
