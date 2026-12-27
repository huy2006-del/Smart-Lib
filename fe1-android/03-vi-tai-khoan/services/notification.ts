import { env } from "../../src/shared/config/env";

export type Notice = { id: string; title: string; body: string; read: boolean };

// Dữ liệu mẫu, chờ BE2 chốt API thông báo
let notices: Notice[] = [
    { id: "1", title: "Sách sắp đến hạn", body: "Còn 3 ngày để trả sách.", read: false },
    { id: "2", title: "Đến hạn ngày mai", body: "Còn 1 ngày để trả sách.", read: false },
    { id: "3", title: "Sách quá hạn", body: "Bạn có khoản phạt cần thanh toán.", read: false },
    { id: "4", title: "Lệnh in #IN-0198", body: "Thanh toán thành công.", read: true },
];

function requireMock() {
    if (env.dataMode === "api") {
        throw new Error("Chưa có API thông báo từ Backend");
    }
}

export async function getNotices(): Promise<Notice[]> {
    requireMock();
    return notices;
}

export async function markRead(id: string) {
    requireMock();
    notices = notices.map((item) => (item.id === id ? { ...item, read: true } : item));
}
