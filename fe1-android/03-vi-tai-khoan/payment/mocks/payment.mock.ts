import type { Bill, Notice, Transaction } from "../types/payment";

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

export const mockStore: { fines: Bill[]; history: Transaction[]; notices: Notice[] } = {
    fines: [{ id: "fine-1", kind: "FINE", code: "PH-0032", title: "Phạt trả sách trễ", detail: "Quá hạn 3 ngày", amount: 6000 }],
    history: [
        { id: "tx-1", kind: "PRINT", title: "Phí in tài liệu", amount: 4000, method: "MOMO", status: "SUCCESS", at: daysAgo(3) },
    ],
    notices: [
        { id: "n1", title: "Sách sắp đến hạn", body: "Còn 3 ngày để trả sách.", read: false, at: daysAgo(0) },
        { id: "n2", title: "Đến hạn ngày mai", body: "Còn 1 ngày để trả sách.", read: false, at: daysAgo(1) },
        { id: "n3", title: "Sách quá hạn", body: "Bạn có khoản phạt cần thanh toán.", read: true, at: daysAgo(2) },
    ],
};
