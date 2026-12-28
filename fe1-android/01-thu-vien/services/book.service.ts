import api from "../../src/shared/api/client";
import { env } from "../../src/shared/config/env";
import { mockBooks } from "../mocks/books.mock";
import type { BookPage } from "../types/book";

export async function getBooks(
    signal?: AbortSignal,
    query = ""
): Promise<BookPage> {
    if (env.dataMode === "mock") {
        if (!query) return mockBooks;
        const normalize = (value: string) =>
            value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d");
        const keyword = normalize(query);
        const items = mockBooks.items.filter(book =>
            [book.name, book.authors].some(value => value && normalize(value).includes(keyword))
        );
        return { ...mockBooks, items, total: items.length };
    }

    const response = await api.get<BookPage>("/titles", {
        params: {
            page: 1,
            size: 20,
            q: query || undefined,
        },
        signal,
    });

    return response.data;
}
