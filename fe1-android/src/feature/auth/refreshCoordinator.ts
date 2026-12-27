import axios from "axios";
import { registerClientAuthHandlers } from "../../shared/api/client";
import {
    clearTokens,
    getTokens,
    saveTokens,
} from "../../shared/storage/tokenStorage";
import { refreshAuthToken } from "../../../03-vi-tai-khoan/auth/services/auth.service";
import type { SessionResponse } from "../../../03-vi-tai-khoan/auth/types/auth";

export type RefreshResult = {
    accessToken: string;
    refreshToken: string;
    session: SessionResponse;
};

let inFlightRefresh: Promise<RefreshResult | null> | null = null;
let onSessionExpiredHandler: ((message: string) => void) | null = null;
let onSessionRefreshedHandler: ((session: SessionResponse) => void) | null =
    null;

export function registerSessionCallbacks(callbacks: {
    onExpired: ((message: string) => void) | null;
    onRefreshed?: ((session: SessionResponse) => void) | null;
}) {
    onSessionExpiredHandler = callbacks.onExpired;
    onSessionRefreshedHandler = callbacks.onRefreshed ?? null;

    if (callbacks.onExpired) {
        registerClientAuthHandlers({
            refreshAccessToken: async () => {
                const result = await runSingleFlightRefresh();
                return result?.accessToken ?? null;
            },
            onSessionExpired: (message) => {
                onSessionExpiredHandler?.(message);
            },
        });
    } else {
        registerClientAuthHandlers(null);
    }
}

/**
 * Đảm bảo tại một thời điểm chỉ có duy nhất 1 request refresh token đang chạy.
 * Không ghi log token ở bất kỳ nhánh nào.
 */
export async function runSingleFlightRefresh(): Promise<RefreshResult | null> {
    if (inFlightRefresh) {
        return inFlightRefresh;
    }

    inFlightRefresh = (async () => {
        try {
            const current = await getTokens();
            if (!current?.refreshToken) {
                return null;
            }

            const session = await refreshAuthToken(current.refreshToken);

            await saveTokens({
                accessToken: session.access_token,
                refreshToken: session.refresh_token,
            });

            onSessionRefreshedHandler?.(session);

            return {
                accessToken: session.access_token,
                refreshToken: session.refresh_token,
                session,
            };
        } catch {
            await clearTokens();
            onSessionExpiredHandler?.(
                "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
            );
            return null;
        } finally {
            inFlightRefresh = null;
        }
    })();

    return inFlightRefresh;
}

/**
 * Helper dùng lại cho các lời gọi cần retry tối đa 1 lần ngoài Axios interceptor.
 */
export async function executeWithSingleRetry<T>(
    task: () => Promise<T>
): Promise<T> {
    try {
        return await task();
    } catch (error) {
        const isUnauthorized =
            axios.isAxiosError(error) && error.response?.status === 401;

        if (!isUnauthorized) {
            throw error;
        }

        const refreshed = await runSingleFlightRefresh();
        if (!refreshed) {
            throw error;
        }

        return task();
    }
}
