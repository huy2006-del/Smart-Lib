import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getNotices, markRead } from "../services/notification";
import { finishMockPayment, getOverview } from "../services/payment";

export function useOverview() {
    return useQuery({ queryKey: ["payment"], queryFn: getOverview });
}

export function useMockPayment() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: finishMockPayment,
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["payment"] }),
    });
}

export function useNotices() {
    return useQuery({ queryKey: ["notices"], queryFn: getNotices });
}

export function useMarkRead() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: markRead,
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notices"] }),
    });
}
