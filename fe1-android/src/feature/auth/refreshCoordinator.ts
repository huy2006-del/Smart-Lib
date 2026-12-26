import axios from "axios";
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

export function registerSessionExpiredHandler(
    handler: ((message: string) => void) | null
) {
    onSessionExpiredHandler = handler;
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
 * Thực thi tác vụ cần xác thực với tối đa 1 lần retry sau khi refresh token.
 * Nhóm trưởng có thể gọi lại coordinator này trong interceptor của shared/api/client.ts.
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
