import { env } from "../../../src/shared/config/env";
import { mockStore } from "../mocks/payment.mock";
import type { Notice } from "../types/payment";

function requireMock() {
    if (env.dataMode === "api") {
        throw new Error("Chưa có API thông báo");
    }
}

export async function getNotices(): Promise<Notice[]> {
    requireMock();
    return [...mockStore.notices];
}

export async function markRead(id: string) {
    requireMock();
    mockStore.notices = mockStore.notices.map((n) => (n.id === id ? { ...n, read: true } : n));
}
