import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AuthRole, CreateDataRequestPayload } from "../types/auth";
import {
    acceptConsent,
    createDataRequest,
    createQrToken,
    exportPersonalData,
    getMyDataRequests,
    getMyProfile,
    withdrawConsent,
} from "../services/auth.service";

export const authQueryKeys = {
    all: ["auth"] as const,
    profile: (role?: AuthRole) => ["auth", "profile", role ?? "current"] as const,
    qrToken: () => ["auth", "qr-token"] as const,
    dataRequests: () => ["auth", "data-requests"] as const,
    dataExport: () => ["auth", "data-export"] as const,
};

export function useMyProfile(role?: AuthRole, enabled = true) {
    return useQuery({
        queryKey: authQueryKeys.profile(role),
        queryFn: ({ signal }) => getMyProfile(role, signal),
        enabled,
    });
}

export function useQrTokenMutation() {
    return useMutation({
        mutationFn: () => createQrToken(),
    });
}

export function useAcceptConsent() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: (consentVersion: string) => acceptConsent(consentVersion),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: authQueryKeys.all });
        },
    });
}

export function useWithdrawConsent() {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: () => withdrawConsent(),
        onSuccess: () => {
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
