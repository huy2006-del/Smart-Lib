import api from "../../src/shared/api/client";
import { env } from "../../src/shared/config/env";

export type Method = "MOMO" | "VIETQR";
export type Status = "PENDING" | "SUCCESS" | "FAILED" | "EXPIRED";

export type Bill = { id: string; title: string; note: string; amount: number };
export type Transaction = {
    id: string;
    title: string;
    amount: number;
    method: Method;
    status: Status;
};
export type Overview = {
    bills: Bill[];
    history: Transaction[];
    quota: { granted: number; used: number; held: number };
};

// Dữ liệu mẫu, chỉ dùng khi EXPO_PUBLIC_DATA_MODE=mock
let data: Overview = {
    bills: [
        { id: "IN-0241", title: "Phí in BaoCao_MMT.pdf", note: "12 trang, 2 bản", amount: 12000 },
        { id: "PH-0032", title: "Phạt trả sách trễ", note: "Quá hạn 3 ngày", amount: 6000 },
    ],
    history: [
        { id: "GD-1", title: "Phí in #IN-0198", amount: 4000, method: "MOMO", status: "SUCCESS" },
    ],
    quota: { granted: 50, used: 18, held: 6 },
};

const wait = () => new Promise((resolve) => setTimeout(resolve, 600));

function requireMock() {
    if (env.dataMode === "api") {
        throw new Error("Chưa có API thanh toán từ Backend");
    }
}

type Fine = { id: string; amount: number; status: string; title_name?: string | null; due_date?: string | null };

export type FinePayment = {
    payment_ref: string;
    pay_url: string | null;
    qr_content: string | null;
    expires_at: string;
};

// Giữ nguyên key khi thử lại cùng một khoản phạt
const keys = new Map<string, string>();

function idempotencyKey(id: string) {
    const key = keys.get(id) ?? `${id}-${Date.now().toString(36)}`;
    keys.set(id, key);
    return key;
}

export async function payFine(id: string): Promise<FinePayment> {
    const res = await api.post<{ payment: FinePayment | null }>(`/fines/${id}/pay`, undefined, {
        headers: { "Idempotency-Key": idempotencyKey(id) },
    });
    if (!res.data.payment) {
        throw new Error("Server không trả thông tin thanh toán");
    }
    return res.data.payment;
}

export function forgetPaymentKey(id: string) {
    keys.delete(id);
}

export async function isFinePaid(id: string) {
    const res = await api.get<Fine[]>("/me/fines");
    return res.data.some((fine) => fine.id === id && fine.status === "PAID");
}

async function getApiOverview(): Promise<Overview> {
    const [fines, quota] = await Promise.all([
        api.get<Fine[]>("/me/fines", { params: { status: "UNPAID" } }),
        api.get<Overview["quota"]>("/me/free-quota"),
    ]);

    return {
        bills: fines.data.map((fine) => ({
            id: fine.id,
            title: fine.title_name ? `Phạt: ${fine.title_name}` : "Khoản phạt",
            note: fine.due_date ? `Hạn trả ${new Date(fine.due_date).toLocaleDateString("vi-VN")}` : "",
            amount: fine.amount,
        })),
        history: [],
        quota: quota.data,
    };
}

export async function getOverview(): Promise<Overview> {
    if (env.dataMode === "api") {
        return getApiOverview();
    }
    await wait();
    return data;
}

export async function finishMockPayment(input: {
    bill: Bill;
    method: Method;
    status: "SUCCESS" | "FAILED" | "EXPIRED";
}) {
    requireMock();
    await wait();

    const { bill, method, status } = input;

    if (!data.bills.some((item) => item.id === bill.id)) {
        throw new Error("Khoản này đã được thanh toán");
    }

    data = {
        ...data,
        bills: status === "SUCCESS" ? data.bills.filter((item) => item.id !== bill.id) : data.bills,
        history: [
            { id: `GD-${Date.now()}`, title: bill.title, amount: bill.amount, method, status },
            ...data.history,
        ],
    };

    return status;
}
