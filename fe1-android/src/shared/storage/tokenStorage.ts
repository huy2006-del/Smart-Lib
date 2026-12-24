import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

export type TokenPair = {
    accessToken: string;
    refreshToken: string;
};

const TOKEN_KEY = "smart_lib_tokens";

let webTokens: TokenPair | null = null;

export async function saveTokens(tokens: TokenPair) {
    if (Platform.OS === "web") {
        webTokens = tokens;
        return;
    }

    await SecureStore.setItemAsync(
        TOKEN_KEY,
        JSON.stringify(tokens)
    );
}

export async function getTokens(): Promise<TokenPair | null> {
    if (Platform.OS === "web") {
        return webTokens;
    }

    const value = await SecureStore.getItemAsync(TOKEN_KEY);

    if (!value) {
        return null;
    }

    const tokens = JSON.parse(value) as TokenPair;

    return tokens;
}

export async function clearTokens() {
    if (Platform.OS === "web") {
        webTokens = null;
        return;
    }

    await SecureStore.deleteItemAsync(TOKEN_KEY);
}