import { onlineManager, useQuery } from "@tanstack/react-query";
import { useNavigation } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { useBooks } from "../../../../01-thu-vien/hooks/useBooks";
import { useFreeQuota } from "../../../../02-in-an/hooks/usePrinting";
import api from "@/shared/api/client";
import { env } from "@/shared/config/env";

type Loan = {
    id: string;
    title_name: string;
    due_date: string;
    overdue: boolean;
};

// BE1 nhắc trước 3 ngày. Bộ lọc due_within trả về cả sách đã quá hạn.
export const reminderDays = 3;

async function getLoans(signal: AbortSignal) {
    const request = async (dueWithin?: number) => {
        const { data } = await api.get<Loan[]>("/me/loans", {
            params: { status: "open", due_within: dueWithin }, signal,
        });
        if (!Array.isArray(data) || data.some(item =>
            !item || typeof item.id !== "string" || !item.id ||
            typeof item.title_name !== "string" || !item.title_name.trim() ||
            typeof item.due_date !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(item.due_date) ||
            typeof item.overdue !== "boolean"
        )) throw new Error("Dữ liệu mượn sách không hợp lệ");
        return data;
    };
    const open = await request();
    const overdue = open.filter(loan => loan.overdue);
    const due = open.length > overdue.length ? await request(reminderDays) : [];
    const dueIds = new Set(due.map(loan => loan.id));
    const upcoming = open.filter(loan => !loan.overdue && dueIds.has(loan.id));
    return { open, upcoming, overdue };
}

// Thay adapter này bằng hook TV2 khi có. null nghĩa là chưa có nguồn đồng bộ.
function useHomeLoans(userId: string) {
    const available = env.dataMode === "api";
    const query = useQuery({
        queryKey: ["library", "loans", userId, "open", reminderDays],
        queryFn: ({ signal }) => getLoans(signal),
        enabled: available,
    });
    return available ? query : null;
}

export function useHomeData(userId: string) {
    const books = useBooks();
    const quota = useFreeQuota();
    const loans = useHomeLoans(userId);
    const navigation = useNavigation();

    // Chỉ tải lại khi quay về Home và dữ liệu đã cũ theo QueryProvider.
    const onFocus = useEffectEvent(() => {
        for (const query of [books, quota, loans]) {
            if (query?.isStale && !query.isFetching) {
                void query.refetch({ cancelRefetch: false });
            }
        }
    });
    useEffect(() => navigation.addListener("focus", () => onFocus()), [navigation]);

    async function refresh() {
        if (!onlineManager.isOnline()) return;
        await Promise.all([books, quota, loans].map(query => query?.refetch({ cancelRefetch: false })));
    }

    return { books, quota, loans, refresh };
}

export type HomeData = ReturnType<typeof useHomeData>;
