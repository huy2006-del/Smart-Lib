import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "../../../src/feature/auth/AuthContext";
import { setPaymentUser } from "../services/session";
import { getNotices, markRead } from "../services/notification.service";
import { getBills, getHistory } from "../services/payment.service";

// Gắn dữ liệu với tài khoản đang đăng nhập
export function usePaymentUser() {
    const { user } = useAuth();
    const id = user?.id ?? "guest";
    setPaymentUser(id, user?.role === "student");
    return id;
}

export function useBills() {
    const id = usePaymentUser();
    return useQuery({ queryKey: ["payment", id, "bills"], queryFn: getBills, staleTime: 0 });
}

export function useHistory() {
    const id = usePaymentUser();
    return useQuery({ queryKey: ["payment", id, "history"], queryFn: getHistory, staleTime: 0 });
}

export function useNotices() {
    const id = usePaymentUser();
    return useQuery({ queryKey: ["payment", id, "notices"], queryFn: getNotices, staleTime: 0 });
}

// Cho header chung của nhóm trưởng
export function useUnreadNoticeCount() {
    return useNotices().data?.filter((notice) => !notice.read).length ?? 0;
}

// Thanh toán xong phải làm mới cả dữ liệu bên in ấn
export function useRefreshPayment() {
    const client = useQueryClient();
    return () => {
        client.invalidateQueries({ queryKey: ["payment"] });
        client.invalidateQueries({ queryKey: ["printing"] });
        client.invalidateQueries({ queryKey: ["library"] });
    };
}

export function useMarkRead() {
    const client = useQueryClient();
    return useMutation({
        mutationFn: markRead,
        onSuccess: () => client.invalidateQueries({ queryKey: ["payment"] }),
    });
}
