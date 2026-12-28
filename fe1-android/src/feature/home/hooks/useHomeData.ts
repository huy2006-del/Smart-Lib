import { useQuery } from "@tanstack/react-query";
import { useBooks } from "../../../../01-thu-vien/hooks/useBooks";
import { mockBooks } from "../../../../01-thu-vien/mocks/books.mock";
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
const reminderDays = 3;

async function getLoans(signal: AbortSignal) {
    if (env.dataMode === "mock") {
        const tomorrow = new Date();
        tomorrow.setDate(tomorrow.getDate() + 1);
        const open = mockBooks.items.slice(0, 1).map(book => ({
            id: book.id,
            title_name: book.name,
            due_date: [
                tomorrow.getFullYear(),
                String(tomorrow.getMonth() + 1).padStart(2, "0"),
                String(tomorrow.getDate()).padStart(2, "0"),
            ].join("-"),
            overdue: false,
        }));
        return { open, upcoming: open };
    }

    const request = async (dueWithin?: number) => {
        const { data } = await api.get<Loan[]>("/me/loans", {
            params: { status: "open", due_within: dueWithin }, signal,
        });
        if (!Array.isArray(data)) throw new Error("Dữ liệu mượn sách không hợp lệ");
        return data;
    };
    const open = await request();
    const due = open.length ? await request(reminderDays) : [];
    return { open, upcoming: due.filter(loan => !loan.overdue) };
}

export function useHomeData(userId: string) {
    const books = useBooks();
    const quota = useFreeQuota();
    const loans = useQuery({
        queryKey: ["library", "loans", userId, "open", reminderDays],
        queryFn: ({ signal }) => getLoans(signal),
        enabled: Boolean(userId),
    });

    async function refresh() {
        const options = { cancelRefetch: false };
        await Promise.all([books.refetch(options), quota.refetch(options), loans.refetch(options)]);
    }

    return { books, quota, loans, refresh };
}

export type HomeData = ReturnType<typeof useHomeData>;
