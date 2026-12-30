import axios from "axios";
import { registerClientAuthHandlers } from "../../shared/api/client";
import {
    clearTokens,
    getTokens,
    saveTokens,
} from "../../shared/storage/tokenStorage";
import {
    getAuthErrorMessage,
    isNetworkOrServerError,
    refreshAuthToken,
} from "../../../03-vi-tai-khoan/auth/services/auth.service";
import type { SessionResponse } from "../../../03-vi-tai-khoan/auth/types/auth";

export type RefreshResult = {
    accessToken: string;
    refreshToken: string;
    session: SessionResponse;
};

let refreshEpoch = 0;
let inFlightRefresh: Promise<RefreshResult | null> | null = null;
let onSessionExpiredHandler: ((message: string) => void) | null = null;
let onSessionRefreshedHandler: ((session: SessionResponse) => void) | null =
    null;
let onNetworkErrorHandler: ((message: string) => void) | null = null;

/**
 * Hủy bỏ kết quả của request refresh đang chạy (gọi khi người dùng đăng xuất).
 */
export function cancelPendingRefresh() {
    refreshEpoch += 1;
    inFlightRefresh = null;
}

export function registerSessionCallbacks(callbacks: {
    onExpired: ((message: string) => void) | null;
    onRefreshed?: ((session: SessionResponse) => void) | null;
    onNetworkError?: ((message: string) => void) | null;
}) {
    onSessionExpiredHandler = callbacks.onExpired;
    onSessionRefreshedHandler = callbacks.onRefreshed ?? null;
    onNetworkErrorHandler = callbacks.onNetworkError ?? null;

    if (callbacks.onExpired) {
        registerClientAuthHandlers({
            refreshAccessToken: async () => {
                const result = await runSingleFlightRefresh();
                return result?.accessToken ?? null;
            },
        });
    } else {
        registerClientAuthHandlers(null);
    }
}

/**
 * Đảm bảo tại một thời điểm chỉ có duy nhất 1 request refresh token đang chạy.
 * - Nếu người dùng đăng xuất trong lúc refresh đang chạy: bỏ qua kết quả, không lưu lại token.
 * - Nếu mất mạng / timeout / 5xx: giữ nguyên token và báo lỗi mạng, không đăng xuất nhầm.
 * - Không ghi log token ở bất kỳ nhánh nào.
 */
export async function runSingleFlightRefresh(): Promise<RefreshResult | null> {
    if (inFlightRefresh) {
        return inFlightRefresh;
    }

    const epoch = refreshEpoch;

    const promise = (async (): Promise<RefreshResult | null> => {
        try {
            const current = await getTokens();
            if (epoch !== refreshEpoch || !current?.refreshToken) {
                return null;
            }

            const session = await refreshAuthToken(current.refreshToken);

            // Người dùng đã đăng xuất trong lúc refresh đang chạy.
            if (epoch !== refreshEpoch) {
                return null;
            }

            await saveTokens({
                accessToken: session.access_token,
                refreshToken: session.refresh_token,
            });

            if (epoch !== refreshEpoch) {
                await clearTokens();
                return null;
            }

            onSessionRefreshedHandler?.(session);

            return {
                accessToken: session.access_token,
                refreshToken: session.refresh_token,
                session,
            };
        } catch (error) {
            if (epoch !== refreshEpoch) {
                return null;
            }

            // Phân biệt mất kết nối mạng với phiên đăng nhập hết hạn.
            if (isNetworkOrServerError(error)) {
                onNetworkErrorHandler?.(getAuthErrorMessage(error));
                return null;
            }

            await clearTokens();
            onSessionExpiredHandler?.(
                "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
            );
            return null;
        } finally {
            if (epoch === refreshEpoch) {
                inFlightRefresh = null;
            }
        }
    })();

    inFlightRefresh = promise;
    return promise;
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
