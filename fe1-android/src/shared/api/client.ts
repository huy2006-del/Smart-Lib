import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { env } from "../config/env";
import { clearTokens, getTokens } from "../storage/tokenStorage";

type RetryableConfig = InternalAxiosRequestConfig & {
    _retry?: boolean;
};

type ClientAuthHandlers = {
    refreshAccessToken: () => Promise<string | null>;
    onSessionExpired?: (message: string) => void;
};

const AUTH_ENDPOINTS = ["/auth/google", "/auth/dev-login", "/auth/refresh"];

let authHandlers: ClientAuthHandlers | null = null;
let pendingRefresh: Promise<string | null> | null = null;

export function registerClientAuthHandlers(handlers: ClientAuthHandlers | null) {
    authHandlers = handlers;
}

function isAuthEndpoint(url?: string): boolean {
    if (!url) return false;
    return AUTH_ENDPOINTS.some((endpoint) => url.startsWith(endpoint));
}

async function getRefreshedAccessToken(): Promise<string | null> {
    if (!authHandlers) {
        return null;
    }

    if (!pendingRefresh) {
        pendingRefresh = authHandlers
            .refreshAccessToken()
            .catch(() => null)
            .finally(() => {
                pendingRefresh = null;
            });
    }

    return pendingRefresh;
}

const api = axios.create({
    baseURL: env.apiBaseUrl,
    timeout: 15000,
    headers: {
        Accept: "application/json",
    },
});

api.interceptors.request.use(async (config) => {
    if (!env.apiBaseUrl) {
        throw new Error("Chưa cấu hình địa chỉ server Backend");
    }

    const path = config.url ?? "";

    if (
        !path.startsWith("/") ||
        path.startsWith("//") ||
        path.includes("\\") ||
        config.baseURL !== env.apiBaseUrl
    ) {
        throw new Error("Đường dẫn API không hợp lệ");
    }

    const tokens = await getTokens();

    if (tokens?.accessToken) {
        config.headers.set("Authorization", `Bearer ${tokens.accessToken}`);
    }

    return config;
});

api.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
        const originalRequest = error.config as RetryableConfig | undefined;

        if (
            !originalRequest ||
            error.response?.status !== 401 ||
            originalRequest._retry ||
            isAuthEndpoint(originalRequest.url) ||
            !authHandlers
        ) {
            return Promise.reject(error);
        }

        // Chỉ retry tối đa một lần sau khi refresh token (single-flight).
        originalRequest._retry = true;

        const newAccessToken = await getRefreshedAccessToken();
        if (!newAccessToken) {
            await clearTokens();
            authHandlers.onSessionExpired?.(
                "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
            );
            return Promise.reject(error);
        }

        originalRequest.headers.set(
            "Authorization",
            `Bearer ${newAccessToken}`
        );

        return api(originalRequest);
    }
);

export default api;
