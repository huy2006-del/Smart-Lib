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
    getAuthErrorMessage,
    getMyProfile,
    isNetworkOrServerError,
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
    cancelPendingRefresh,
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
    networkNotice: string | null;
    shouldShowConsentGate: boolean;
    clearAuthNotice: () => void;
    clearNetworkNotice: () => void;
    retryRestoreSession: () => Promise<void>;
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
    const [networkNotice, setNetworkNotice] = useState<string | null>(null);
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
            // Hủy refresh đang chạy trước khi xóa token để không bị tự ghi lại token sau đăng xuất.
            cancelPendingRefresh();
            await clearTokens();
            queryClient.clear();

            if (env.dataMode === "mock") {
                resetMockAuthState();
            }

            if (mountedRef.current) {
                setUser(null);
                setDismissedConsentVersion(null);
                setNetworkNotice(null);
                setSessionStatus("unauthenticated");
                setAuthNotice(notice);
            }
        },
        [queryClient]
    );

    const applySessionAndSyncProfile = useCallback(
        async (session: SessionResponse, epoch: number) => {
            if (epoch !== sessionEpochRef.current) {
                return;
            }

            // Xóa cache tài khoản cũ trước khi lưu phiên mới.
            queryClient.clear();

            await saveTokens({
                accessToken: session.access_token,
                refreshToken: session.refresh_token,
            });

            if (epoch !== sessionEpochRef.current) {
                await clearTokens();
                return;
            }

            let summary = toAuthUserSummary(session);

            // Đồng bộ hồ sơ đầy đủ từ GET /me ngay sau khi đăng nhập (nếu lỗi mạng thì tạm dùng session).
            try {
                const profile = await getMyProfile(summary.role);
                if (epoch !== sessionEpochRef.current) {
                    return;
                }
                summary = toAuthUserSummary(profile);
                queryClient.setQueryData(
                    ["auth", "profile", profile.user.id],
                    profile
                );
            } catch (error) {
                if (
                    isNetworkOrServerError(error) &&
                    mountedRef.current &&
                    epoch === sessionEpochRef.current
                ) {
                    setNetworkNotice(getAuthErrorMessage(error));
                }
            }

            if (mountedRef.current && epoch === sessionEpochRef.current) {
                setAuthNotice(null);
                setDismissedConsentVersion(null);
                setUser(summary);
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
            onNetworkError: (message) => {
                if (mountedRef.current) {
                    setNetworkNotice(message);
                }
            },
            onRefreshed: (session) => {
                const epoch = sessionEpochRef.current;
                if (!mountedRef.current) return;

                const refreshedSummary = toAuthUserSummary(session);
                setNetworkNotice(null);
                setUser(refreshedSummary);
                setSessionStatus("authenticated");

                // Đồng bộ lại thông tin từ GET /me sau khi làm mới phiên.
                void getMyProfile(refreshedSummary.role)
                    .then((profile) => {
                        if (
                            mountedRef.current &&
                            epoch === sessionEpochRef.current
                        ) {
                            queryClient.setQueryData(
                                ["auth", "profile", profile.user.id],
                                profile
                            );
                            setUser(toAuthUserSummary(profile));
                        }
                    })
                    .catch(() => {
                        // Đã cập nhật từ session refresh response; không đăng xuất nếu mạng yếu tạm thời.
                    });
            },
        });

        return () => {
            registerSessionCallbacks({
                onExpired: null,
                onRefreshed: null,
                onNetworkError: null,
            });
        };
    }, [clearLocalSession, queryClient]);

    const restoreSession = useCallback(async () => {
        const epoch = ++sessionEpochRef.current;

        if (mountedRef.current) {
            setSessionStatus("loading");
            setNetworkNotice(null);
        }

        try {
            const tokens = await getTokens();

            if (epoch !== sessionEpochRef.current) {
                return;
            }

            if (!tokens?.accessToken && !tokens?.refreshToken) {
                if (mountedRef.current) {
                    setSessionStatus("unauthenticated");
                }
                return;
            }

            if (env.dataMode === "mock") {
                const role: AuthRole =
                    tokens.accessToken.includes("lecturer") ||
                    tokens.accessToken.includes("staff")
                        ? "lecturer"
                        : "student";
                const profile = await getMyProfile(role);

                if (mountedRef.current && epoch === sessionEpochRef.current) {
                    queryClient.setQueryData(
                        ["auth", "profile", profile.user.id],
                        profile
                    );
                    setUser(toAuthUserSummary(profile));
                    setSessionStatus("authenticated");
                }
                return;
            }

            const profile = await executeWithSingleRetry(() => getMyProfile());

            if (mountedRef.current && epoch === sessionEpochRef.current) {
                queryClient.setQueryData(
                    ["auth", "profile", profile.user.id],
                    profile
                );
                setNetworkNotice(null);
                setUser(toAuthUserSummary(profile));
                setSessionStatus("authenticated");
            }
        } catch (error) {
            if (epoch !== sessionEpochRef.current) {
                return;
            }

            // Mất mạng / timeout / lỗi server 5xx: giữ nguyên token trong SecureStore, không đăng xuất nhầm.
            if (isNetworkOrServerError(error)) {
                if (mountedRef.current) {
                    setNetworkNotice(getAuthErrorMessage(error));
                    setSessionStatus("unauthenticated");
                }
                return;
            }

            await clearLocalSession(getAuthErrorMessage(error));
        }
    }, [clearLocalSession, queryClient]);

    // Kiểm tra phiên đã lưu lúc mở app (UC-01).
    useEffect(() => {
        void restoreSession();
    }, [restoreSession]);

    const applyProfileFromServer = useCallback(
        (profile: BackendPermissions) => {
            const summary = toAuthUserSummary(profile);
            setNetworkNotice(null);
            setUser(summary);

            if (!summary.consentRequired) {
                setDismissedConsentVersion(null);
            }
        },
        []
    );

    const refreshProfileFromServer = useCallback(async () => {
        if (!user) return null;
        const epoch = sessionEpochRef.current;
        const profile = await getMyProfile(user.role);
        if (mountedRef.current && epoch === sessionEpochRef.current) {
            queryClient.setQueryData(
                ["auth", "profile", profile.user.id],
                profile
            );
            applyProfileFromServer(profile);
        }
        return profile;
    }, [applyProfileFromServer, queryClient, user]);

    const signInMock = useCallback(
        (role: AuthRole, options?: { requireConsent?: boolean }) => {
            if (env.dataMode !== "mock") {
                throw new Error("Chỉ được sử dụng trong chế độ mock");
            }

            cancelPendingRefresh();
            setMockRole(role);
            if (options?.requireConsent !== undefined) {
                setMockNeedsConsent(options.requireConsent);
            }
            const session = buildMockSession(role);
            const epoch = ++sessionEpochRef.current;

            queryClient.clear();
            setAuthNotice(null);
            setNetworkNotice(null);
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
            cancelPendingRefresh();
            const epoch = ++sessionEpochRef.current;
            const session = await loginWithGoogle(idToken);
            await applySessionAndSyncProfile(session, epoch);
        },
        [applySessionAndSyncProfile]
    );

    const signInWithDevLogin = useCallback(
        async (email: string, fullName?: string) => {
            cancelPendingRefresh();
            const epoch = ++sessionEpochRef.current;
            const session = await loginWithDevApi(email, fullName);
            await applySessionAndSyncProfile(session, epoch);
        },
        [applySessionAndSyncProfile]
    );

    const refreshSession = useCallback(async () => {
        const result = await runSingleFlightRefresh();
        return Boolean(result);
    }, []);

    const simulateConsentVersionChange = useCallback(async () => {
        if (env.dataMode !== "mock" || !user) return;
        bumpMockConsentVersion();
        const updatedProfile = await getMyProfile(user.role);
        queryClient.setQueryData(
            ["auth", "profile", updatedProfile.user.id],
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

    const clearNetworkNotice = useCallback(() => {
        setNetworkNotice(null);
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
                networkNotice,
                shouldShowConsentGate,
                clearAuthNotice,
                clearNetworkNotice,
                retryRestoreSession: restoreSession,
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
