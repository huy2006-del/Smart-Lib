import api from "../../src/shared/api/client";
import { env } from "../../src/shared/config/env";
import { mockBooks } from "../mocks/books.mock";
import type { BookPage } from "../types/book";

export async function getBooks(
    signal?: AbortSignal
): Promise<BookPage> {
    if (env.dataMode === "mock") {
        return mockBooks;
    }

    const response = await api.get<BookPage>("/titles", {
        params: {
            page: 1,
            size: 20,
        },
        signal,
    });

    return response.data;
}