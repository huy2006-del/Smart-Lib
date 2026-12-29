import api from "../../../src/shared/api/client";
import { env } from "../../../src/shared/config/env";
import { mockPayJobSuccess } from "../../../02-in-an/mocks/printing.mock";
import { getMyPrintJobs, getPrintJobDetail } from "../../../02-in-an/services/printing.service";
import { mockStore, paymentUserId } from "./session";
import type { Bill, Method, PaymentInfo, Transaction, TxStatus } from "../types/payment";

type Fine = { id: string; amount: number; status: string; title_name?: string | null };

const isMock = () => env.dataMode === "mock";
// Khoản đang chờ: mở lại thì dùng lại mã cũ, không tạo thanh toán thứ hai
const pending = new Map<string, { method: Method; info: PaymentInfo }>();
const idemKeys = new Map<string, string>();
const keyOf = (bill: Bill) => `${paymentUserId()}:${bill.id}`;

async function getFineBills(): Promise<Bill[]> {
    if (isMock()) {
        return [...mockStore().fines];
    }
    const res = await api.get<Fine[]>("/me/fines", { params: { status: "UNPAID" } });
    return res.data.map((fine) => ({
        id: fine.id,
        kind: "FINE",
        code: fine.id.slice(0, 8),
        title: "Phạt thư viện",
        detail: fine.title_name ?? "",
        amount: fine.amount,
    }));
}

export async function getBills(): Promise<Bill[]> {
    const [jobs, fines] = await Promise.all([getMyPrintJobs("AWAITING_PAYMENT"), getFineBills()]);
    const prints: Bill[] = jobs.map((job) => ({
        id: job.id,
        kind: "PRINT",
        code: job.code,
        title: "Phí in tài liệu",
        detail: job.original_name ?? job.code,
        amount: job.amount_held,
    }));
    return [...prints, ...fines];
}

export async function getHistory(): Promise<Transaction[]> {
    if (!isMock()) {
        throw new Error("Chưa có API lịch sử giao dịch");
    }
    return [...mockStore().history];
}

function setMockStatus(ref: string, status: TxStatus) {
    mockStore().history = mockStore().history.map((tx) => (tx.id === ref ? { ...tx, status } : tx));
}

export async function startPayment(bill: Bill, method: Method): Promise<PaymentInfo> {
    const old = pending.get(keyOf(bill));
    if (isMock() && old && Date.parse(old.info.expires_at) > Date.now()) {
        if (old.method === method) {
            return old.info;
        }
        setMockStatus(old.info.payment_ref, "FAILED");
    }

    let info: PaymentInfo;
    if (isMock()) {
        const ref = `GD-${Date.now()}`;
        info = {
            payment_ref: ref,
            pay_url: null,
            qr_content: `MOCK|${method}|${bill.code}|${bill.amount}`,
            expires_at: new Date(Date.now() + 5 * 60000).toISOString(),
        };
        mockStore().history = [
            { id: ref, kind: bill.kind, title: bill.title, amount: bill.amount, method, status: "PENDING", at: new Date().toISOString() },
            ...mockStore().history,
        ];
    } else if (bill.kind === "FINE") {
        const key = idemKeys.get(keyOf(bill)) ?? `${bill.id}-${Date.now().toString(36)}`;
        idemKeys.set(keyOf(bill), key);
        const res = await api.post<{ payment: PaymentInfo | null }>(`/fines/${bill.id}/pay`, undefined, {
            headers: { "Idempotency-Key": key },
        });
        if (!res.data.payment) {
            throw new Error("Server chưa trả thông tin thanh toán");
        }
        info = res.data.payment;
    } else {
        const job = await getPrintJobDetail(bill.id);
        if (!job.payment) {
            throw new Error("Server chưa trả thông tin thanh toán");
        }
        info = job.payment;
    }

    pending.set(keyOf(bill), { method, info });
    return info;
}

export function expirePayment(bill: Bill, ref: string) {
    pending.delete(keyOf(bill));
    idemKeys.delete(keyOf(bill));
    if (isMock()) {
        setMockStatus(ref, "EXPIRED");
    }
}

export async function checkPaid(bill: Bill): Promise<TxStatus> {
    if (isMock()) {
        return "PENDING";
    }
    if (bill.kind === "FINE") {
        const res = await api.get<Fine[]>("/me/fines");
        return res.data.some((f) => f.id === bill.id && f.status === "PAID") ? "SUCCESS" : "PENDING";
    }
    const job = await getPrintJobDetail(bill.id);
    return job.status !== "AWAITING_PAYMENT" && job.amount_paid > 0 ? "SUCCESS" : "PENDING";
}

// Chỉ dùng ở mode mock để giả lập kết quả từ cổng thanh toán
export async function finishMockPayment(bill: Bill, ref: string, status: "SUCCESS" | "FAILED"): Promise<TxStatus> {
    if (!isMock()) {
        throw new Error("Chỉ giả lập được ở mode mock");
    }
    pending.delete(keyOf(bill));
    setMockStatus(ref, status);

    if (status === "SUCCESS") {
        if (bill.kind === "PRINT") {
            mockPayJobSuccess(bill.id);
        } else {
            mockStore().fines = mockStore().fines.filter((fine) => fine.id !== bill.id);
        }
        mockStore().notices = [
            { id: ref, title: "Thanh toán thành công", body: `${bill.title} (${bill.code})`, read: false, at: new Date().toISOString() },
            ...mockStore().notices,
        ];
    }
    return status;
}
