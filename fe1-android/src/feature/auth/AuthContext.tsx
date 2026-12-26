import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { env } from "../../shared/config/env";
import {
    clearTokens,
    getTokens,
    saveTokens,
} from "../../shared/storage/tokenStorage";
import {
    buildMockSession,
    resetMockAuthState,
    setMockRole,
} from "../../../03-vi-tai-khoan/auth/mocks/auth.mock";
import {
    getMyProfile,
    loginWithGoogle,
    toAuthUserSummary,
} from "../../../03-vi-tai-khoan/auth/services/auth.service";
import type {
    AuthRole,
    AuthUserSummary,
} from "../../../03-vi-tai-khoan/auth/types/auth";
import {
    executeWithSingleRetry,
    registerSessionExpiredHandler,
    runSingleFlightRefresh,
} from "./refreshCoordinator";

export type User = AuthUserSummary;
export type SessionStatus = "loading" | "authenticated" | "unauthenticated";

type AuthContextType = {
    user: User | null;
    sessionStatus: SessionStatus;
    authNotice: string | null;
    clearAuthNotice: () => void;
    signInMock: (role: AuthRole) => void;
    signInWithGoogle: (idToken: string) => Promise<void>;
    refreshSession: () => Promise<boolean>;
    syncUserPermissions: (
        patch: Partial<
            Pick<
                User,
                | "canBorrow"
                | "canPrint"
                | "consentRequired"
                | "consentVersion"
                | "status"
            >
        >
    ) => void;
    simulateExpiredSession: () => Promise<void>;
    signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
    const queryClient = useQueryClient();
    const [user, setUser] = useState<User | null>(null);
    const [sessionStatus, setSessionStatus] =
        useState<SessionStatus>("loading");
    const [authNotice, setAuthNotice] = useState<string | null>(null);
    const mountedRef = useRef(true);
    const sessionEpochRef = useRef(0);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
        };
    }, []);

    const clearLocalSession = useCallback(
        async (notice: string | null = null) => {
            sessionEpochRef.current += 1;
            await clearTokens();
            queryClient.clear();

            if (env.dataMode === "mock") {
                resetMockAuthState();
            }

            if (mountedRef.current) {
                setUser(null);
                setSessionStatus("unauthenticated");
                setAuthNotice(notice);
            }
        },
        [queryClient]
    );

    useEffect(() => {
        registerSessionExpiredHandler((message) => {
            void clearLocalSession(message);
        });

        return () => {
            registerSessionExpiredHandler(null);
        };
    }, [clearLocalSession]);

    // Kiểm tra phiên đã lưu lúc mở app (UC-01).
    useEffect(() => {
        let cancelled = false;

        async function restoreSession() {
            try {
                const tokens = await getTokens();

                if (!tokens?.accessToken && !tokens?.refreshToken) {
                    if (!cancelled && mountedRef.current) {
                        setSessionStatus("unauthenticated");
                    }
                    return;
                }

                if (env.dataMode === "mock") {
                    const role: AuthRole = tokens.accessToken.includes("lecturer")
                        ? "lecturer"
                        : "student";
                    const session = buildMockSession(role);

                    if (!cancelled && mountedRef.current) {
                        setUser(toAuthUserSummary(session));
                        setSessionStatus("authenticated");
                    }
                    return;
                }

                const profile = await executeWithSingleRetry(() =>
                    getMyProfile()
                );

                if (!cancelled && mountedRef.current) {
                    setUser(toAuthUserSummary(profile));
                    setSessionStatus("authenticated");
                }
            } catch {
                await clearLocalSession(
                    "Phiên đăng nhập đã hết hạn hoặc không hợp lệ."
                );
            }
        }

        void restoreSession();

        return () => {
            cancelled = true;
        };
    }, [clearLocalSession]);

    const signInMock = useCallback(
        (role: AuthRole) => {
            if (env.dataMode !== "mock") {
                throw new Error("Chỉ được sử dụng trong chế độ mock");
            }

            setMockRole(role);
            const session = buildMockSession(role);
            const epoch = ++sessionEpochRef.current;

            queryClient.clear();
            setAuthNotice(null);
            setUser(toAuthUserSummary(session));
            setSessionStatus("authenticated");

            void saveTokens({
                accessToken: session.access_token,
                refreshToken: session.refresh_token,
            }).then(() => {
                // Nếu user đăng xuất ngay sau khi đăng nhập, xóa token cũ vừa ghi.
                if (epoch !== sessionEpochRef.current) {
                    void clearTokens();
                }
            });
        },
        [queryClient]
    );

    const signInWithGoogle = useCallback(
        async (idToken: string) => {
            const epoch = ++sessionEpochRef.current;
            const session = await loginWithGoogle(idToken);

            if (epoch !== sessionEpochRef.current) {
                return;
            }

            await saveTokens({
                accessToken: session.access_token,
                refreshToken: session.refresh_token,
            });

            if (epoch !== sessionEpochRef.current) {
                await clearTokens();
                return;
            }

            queryClient.clear();

            if (mountedRef.current) {
                setAuthNotice(null);
                setUser(toAuthUserSummary(session));
                setSessionStatus("authenticated");
            }
        },
        [queryClient]
    );

    const refreshSession = useCallback(async () => {
        const result = await runSingleFlightRefresh();
        if (!result) {
            return false;
        }

        if (mountedRef.current) {
            setUser(toAuthUserSummary(result.session));
            setSessionStatus("authenticated");
        }

        return true;
    }, []);

    const syncUserPermissions = useCallback(
        (
            patch: Partial<
                Pick<
                    User,
                    | "canBorrow"
                    | "canPrint"
                    | "consentRequired"
                    | "consentVersion"
                    | "status"
                >
            >
        ) => {
            setUser((prev) => (prev ? { ...prev, ...patch } : prev));
        },
        []
    );

    const simulateExpiredSession = useCallback(async () => {
        await clearLocalSession(
            "Phiên đăng nhập đã hết hạn (mô phỏng). Vui lòng đăng nhập lại."
        );
    }, [clearLocalSession]);

    const signOut = useCallback(async () => {
        await clearLocalSession(null);
    }, [clearLocalSession]);

    const clearAuthNotice = useCallback(() => {
        setAuthNotice(null);
    }, []);

    return (
        <AuthContext.Provider
            value={{
                user,
                sessionStatus,
                authNotice,
                clearAuthNotice,
                signInMock,
                signInWithGoogle,
                refreshSession,
                syncUserPermissions,
                simulateExpiredSession,
                signOut,
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error("useAuth phải nằm trong AuthProvider");
    }

    return context;
}
