export const env = {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? "",
    dataMode: process.env.EXPO_PUBLIC_DATA_MODE === "api"
        ? "api"
        : "mock",
};