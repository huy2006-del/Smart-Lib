export type Method = "VIETQR" | "MOMO";
export type TxStatus = "PENDING" | "SUCCESS" | "FAILED" | "EXPIRED";
export type BillKind = "PRINT" | "FINE";

export type Bill = { id: string; kind: BillKind; code: string; title: string; detail: string; amount: number };

export type Transaction = {
    id: string;
    kind: BillKind;
    title: string;
    amount: number;
    method: Method;
    status: TxStatus;
    at: string;
};

export type PaymentInfo = { payment_ref: string; pay_url: string | null; qr_content: string | null; expires_at: string };

export type Notice = { id: string; title: string; body: string; read: boolean; at: string };
