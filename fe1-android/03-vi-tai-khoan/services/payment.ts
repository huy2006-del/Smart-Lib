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

export async function getOverview(): Promise<Overview> {
    requireMock();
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
