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
    bumpMockConsentVersion,
    resetMockAuthState,
    setMockNeedsConsent,
    setMockRole,
} from "../../../03-vi-tai-khoan/auth/mocks/auth.mock";
import {
    getMyProfile,
    loginWithDevApi,
    loginWithGoogle,
    toAuthUserSummary,
} from "../../../03-vi-tai-khoan/auth/services/auth.service";
import type {
    AuthRole,
    AuthUserSummary,
    BackendPermissions,
    SessionResponse,
    UserProfile,
} from "../../../03-vi-tai-khoan/auth/types/auth";
import {
    executeWithSingleRetry,
    registerSessionCallbacks,
    runSingleFlightRefresh,
} from "./refreshCoordinator";

export type User = AuthUserSummary;
export type SessionStatus = "loading" | "authenticated" | "unauthenticated";

type AuthContextType = {
    user: User | null;
    sessionStatus: SessionStatus;
    authNotice: string | null;
    shouldShowConsentGate: boolean;
    clearAuthNotice: () => void;
    dismissConsentGateForCurrentVersion: () => void;
    applyProfileFromServer: (profile: BackendPermissions) => void;
    refreshProfileFromServer: () => Promise<UserProfile | null>;
    signInMock: (
        role: AuthRole,
        options?: { requireConsent?: boolean }
    ) => void;
    signInWithGoogle: (idToken: string) => Promise<void>;
    signInWithDevLogin: (email: string, fullName?: string) => Promise<void>;
    refreshSession: () => Promise<boolean>;
    simulateConsentVersionChange: () => Promise<void>;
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
    const [dismissedConsentVersion, setDismissedConsentVersion] = useState<
        string | null
    >(null);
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
                setDismissedConsentVersion(null);
                setSessionStatus("unauthenticated");
                setAuthNotice(notice);
            }
        },
        [queryClient]
    );

    const applySessionResponse = useCallback(
        async (session: SessionResponse, epoch: number) => {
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
                setDismissedConsentVersion(null);
                setUser(toAuthUserSummary(session));
                setSessionStatus("authenticated");
            }
        },
        [queryClient]
    );

    useEffect(() => {
        registerSessionCallbacks({
            onExpired: (message) => {
                void clearLocalSession(message);
            },
            onRefreshed: (session) => {
                if (mountedRef.current) {
                    setUser(toAuthUserSummary(session));
                    setSessionStatus("authenticated");
                }
            },
        });

        return () => {
            registerSessionCallbacks({ onExpired: null, onRefreshed: null });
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
                    const role: AuthRole = tokens.accessToken.includes(
                        "lecturer"
                    )
                        ? "lecturer"
                        : "student";
                    const profile = await getMyProfile(role);

                    if (!cancelled && mountedRef.current) {
                        setUser(toAuthUserSummary(profile));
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

    const applyProfileFromServer = useCallback(
        (profile: BackendPermissions) => {
            const summary = toAuthUserSummary(profile);
            setUser(summary);

            if (!summary.consentRequired) {
                setDismissedConsentVersion(null);
            }
        },
        []
    );

    const refreshProfileFromServer = useCallback(async () => {
        if (!user) return null;
        const profile = await getMyProfile(user.role);
        if (mountedRef.current) {
            applyProfileFromServer(profile);
        }
        return profile;
    }, [applyProfileFromServer, user]);

    const signInMock = useCallback(
        (role: AuthRole, options?: { requireConsent?: boolean }) => {
            if (env.dataMode !== "mock") {
                throw new Error("Chỉ được sử dụng trong chế độ mock");
            }

            setMockRole(role);
            if (options?.requireConsent !== undefined) {
                setMockNeedsConsent(options.requireConsent);
            }
            const session = buildMockSession(role);
            const epoch = ++sessionEpochRef.current;

            queryClient.clear();
            setAuthNotice(null);
            setDismissedConsentVersion(null);
            setUser(toAuthUserSummary(session));
            setSessionStatus("authenticated");

            void saveTokens({
                accessToken: session.access_token,
                refreshToken: session.refresh_token,
            }).then(() => {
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
            await applySessionResponse(session, epoch);
        },
        [applySessionResponse]
    );

    const signInWithDevLogin = useCallback(
        async (email: string, fullName?: string) => {
            const epoch = ++sessionEpochRef.current;
            const session = await loginWithDevApi(email, fullName);
            await applySessionResponse(session, epoch);
        },
        [applySessionResponse]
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

    const simulateConsentVersionChange = useCallback(async () => {
        if (env.dataMode !== "mock" || !user) return;
        bumpMockConsentVersion();
        const updatedProfile = await getMyProfile(user.role);
        queryClient.setQueryData(
            ["auth", "profile", user.role],
            updatedProfile
        );
        if (mountedRef.current) {
            setDismissedConsentVersion(null);
            setUser(toAuthUserSummary(updatedProfile));
        }
    }, [queryClient, user]);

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

    const dismissConsentGateForCurrentVersion = useCallback(() => {
        if (user?.consentVersion) {
            setDismissedConsentVersion(user.consentVersion);
        }
    }, [user?.consentVersion]);

    // Tự động hiển thị màn hình đồng ý khi chưa đồng ý hoặc khi phiên bản điều khoản thay đổi.
    const shouldShowConsentGate = Boolean(
        user &&
            user.consentRequired &&
            dismissedConsentVersion !== user.consentVersion
    );

    return (
        <AuthContext.Provider
            value={{
                user,
                sessionStatus,
                authNotice,
                shouldShowConsentGate,
                clearAuthNotice,
                dismissConsentGateForCurrentVersion,
                applyProfileFromServer,
                refreshProfileFromServer,
                signInMock,
                signInWithGoogle,
                signInWithDevLogin,
                refreshSession,
                simulateConsentVersionChange,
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
