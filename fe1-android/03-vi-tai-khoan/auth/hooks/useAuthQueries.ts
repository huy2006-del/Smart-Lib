import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthRole, CreateDataRequestPayload } from "../types/auth";
import {
    acceptConsent,
    createDataRequest,
    createQrToken,
    exportPersonalData,
    getCampusesList,
    getMyDataRequests,
    getMyProfile,
    withdrawConsent,
} from "../services/auth.service";

// Gắn userId vào query key để tránh dùng nhầm cache khi đổi tài khoản.
export const authQueryKeys = {
    all: ["auth"] as const,
    profile: (userId?: string | null) =>
        ["auth", "profile", userId ?? "anonymous"] as const,
    campuses: () => ["auth", "campuses"] as const,
    dataRequests: (userId?: string | null) =>
        ["auth", "data-requests", userId ?? "anonymous"] as const,
};

export function useMyProfile(
    userId?: string | null,
    role?: AuthRole,
    enabled = true
) {
    return useQuery({
        queryKey: authQueryKeys.profile(userId),
        queryFn: ({ signal }) => getMyProfile(role, signal),
        enabled: enabled && Boolean(userId),
    });
}

export function useCampusesList(enabled = true) {
    return useQuery({
        queryKey: authQueryKeys.campuses(),
        queryFn: ({ signal }) => getCampusesList(signal),
        enabled,
        staleTime: 5 * 60 * 1000,
    });
}

export function useQrTokenMutation() {
    return useMutation({
        mutationFn: () => createQrToken(),
    });
}

/**
 * Sau khi đồng ý xử lý dữ liệu, luôn gọi lại GET /me để cập nhật quyền mượn/in từ BE.
 */
export function useAcceptConsent(userId?: string | null, role?: AuthRole) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async (consentVersion: string) => {
            await acceptConsent(consentVersion);
            return getMyProfile(role);
        },
        onSuccess: (updatedProfile) => {
            queryClient.setQueryData(
                authQueryKeys.profile(userId ?? updatedProfile.user.id),
                updatedProfile
            );
            queryClient.invalidateQueries({
                queryKey: authQueryKeys.profile(userId ?? updatedProfile.user.id),
            });
        },
    });
}

/**
 * Sau khi rút đồng ý, luôn gọi lại GET /me để cập nhật quyền mượn/in từ BE.
 */
export function useWithdrawConsent(userId?: string | null, role?: AuthRole) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async () => {
            await withdrawConsent();
            return getMyProfile(role);
        },
        onSuccess: (updatedProfile) => {
            queryClient.setQueryData(
                authQueryKeys.profile(userId ?? updatedProfile.user.id),
                updatedProfile
            );
            queryClient.invalidateQueries({
                queryKey: authQueryKeys.profile(userId ?? updatedProfile.user.id),
            });
        },
    });
}

export function useMyDataRequests(userId?: string | null, enabled = true) {
    return useQuery({
        queryKey: authQueryKeys.dataRequests(userId),
        queryFn: ({ signal }) => getMyDataRequests(signal),
        enabled: enabled && Boolean(userId),
    });
}

export function useCreateDataRequest(userId?: string | null) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (payload: CreateDataRequestPayload) =>
            createDataRequest(payload),
        onSuccess: () => {
            queryClient.invalidateQueries({
                queryKey: authQueryKeys.dataRequests(userId),
            });
        },
    });
}

export function useExportPersonalData(
    userId?: string | null,
    role?: AuthRole
) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: () => exportPersonalData(role),
        onSuccess: () => {
            queryClient.invalidateQueries({
                queryKey: authQueryKeys.dataRequests(userId),
            });
        },
    });
}
