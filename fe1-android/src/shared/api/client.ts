import axios from "axios";
import { env } from "../config/env";
import { getTokens } from "../storage/tokenStorage";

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
        config.headers.set(
            "Authorization",
            `Bearer ${tokens.accessToken}`
        );
    }

    return config;
});

export default api;