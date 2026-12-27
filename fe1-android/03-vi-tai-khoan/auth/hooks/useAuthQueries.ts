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

export const authQueryKeys = {
    all: ["auth"] as const,
    profile: (role?: AuthRole) => ["auth", "profile", role ?? "current"] as const,
    campuses: () => ["auth", "campuses"] as const,
    dataRequests: () => ["auth", "data-requests"] as const,
};

export function useMyProfile(role?: AuthRole, enabled = true) {
    return useQuery({
        queryKey: authQueryKeys.profile(role),
        queryFn: ({ signal }) => getMyProfile(role, signal),
        enabled,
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
export function useAcceptConsent(role?: AuthRole) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async (consentVersion: string) => {
            await acceptConsent(consentVersion);
            return getMyProfile(role);
        },
        onSuccess: (updatedProfile) => {
            queryClient.setQueryData(
                authQueryKeys.profile(role),
                updatedProfile
            );
            queryClient.invalidateQueries({ queryKey: authQueryKeys.all });
        },
    });
}

/**
 * Sau khi rút đồng ý, luôn gọi lại GET /me để cập nhật quyền mượn/in từ BE.
 */
export function useWithdrawConsent(role?: AuthRole) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async () => {
            await withdrawConsent();
            return getMyProfile(role);
        },
        onSuccess: (updatedProfile) => {
            queryClient.setQueryData(
                authQueryKeys.profile(role),
                updatedProfile
            );
            queryClient.invalidateQueries({ queryKey: authQueryKeys.all });
        },
    });
}

export function useMyDataRequests(enabled = true) {
    return useQuery({
        queryKey: authQueryKeys.dataRequests(),
        queryFn: ({ signal }) => getMyDataRequests(signal),
        enabled,
    });
}

export function useCreateDataRequest() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (payload: CreateDataRequestPayload) =>
            createDataRequest(payload),
        onSuccess: () => {
            queryClient.invalidateQueries({
                queryKey: authQueryKeys.dataRequests(),
            });
        },
    });
}

export function useExportPersonalData(role?: AuthRole) {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: () => exportPersonalData(role),
        onSuccess: () => {
            queryClient.invalidateQueries({
                queryKey: authQueryKeys.dataRequests(),
            });
        },
    });
}
