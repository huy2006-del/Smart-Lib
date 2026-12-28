import { useQuery } from "@tanstack/react-query";
import { getBooks } from "../services/book.service";

export function useBooks(search = "") {
    const query = search.trim();
    return useQuery({
        queryKey: query ? ["library", "books", 1, query] : ["library", "books", 1],
        queryFn: ({ signal }) => getBooks(signal, query),
    });
}
