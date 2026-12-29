import type { Bill, Notice, Transaction } from "../types/payment";

const daysAgo = (days: number) => new Date(Date.now() - days * 86400000).toISOString();

type Store = { fines: Bill[]; history: Transaction[]; notices: Notice[] };

const stores = new Map<string, Store>();

// Mỗi tài khoản một kho dữ liệu mẫu riêng. Sinh viên có sẵn khoản phạt, tài khoản khác thì trống.
export function mockStoreFor(userId: string, isStudent: boolean): Store {
    let store = stores.get(userId);
    if (!store) {
        store = !isStudent
            ? { fines: [], history: [], notices: [] }
            : {
                  fines: [{ id: "fine-1", kind: "FINE", code: "PH-0032", title: "Phạt trả sách trễ", detail: "Quá hạn 3 ngày", amount: 6000 }],
                  history: [],
                  notices: [
                      { id: "n1", title: "Sách sắp đến hạn", body: "Còn 3 ngày để trả sách.", read: false, at: daysAgo(0) },
                      { id: "n2", title: "Sách quá hạn", body: "Bạn có khoản phạt cần thanh toán.", read: false, at: daysAgo(1) },
                  ],
              };
        stores.set(userId, store);
    }
    return store;
}
