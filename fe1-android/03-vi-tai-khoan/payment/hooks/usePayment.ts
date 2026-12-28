import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getNotices, markRead } from "../services/notification.service";
import { getBills, getHistory } from "../services/payment.service";

export const useBills = () => useQuery({ queryKey: ["payment", "bills"], queryFn: getBills, staleTime: 0 });
export const useHistory = () => useQuery({ queryKey: ["payment", "history"], queryFn: getHistory, staleTime: 0 });
export const useNotices = () => useQuery({ queryKey: ["payment", "notices"], queryFn: getNotices, staleTime: 0 });

// Thanh toán xong phải làm mới cả dữ liệu bên in ấn
export function useRefreshPayment() {
    const client = useQueryClient();
    return () => {
        client.invalidateQueries({ queryKey: ["payment"] });
        client.invalidateQueries({ queryKey: ["printing"] });
    };
}

export function useMarkRead() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: markRead,
        onSuccess: () => client.invalidateQueries({ queryKey: ["payment", "notices"] }),
    });
}
