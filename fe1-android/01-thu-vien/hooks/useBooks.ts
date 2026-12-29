import { useQuery } from "@tanstack/react-query";
import { getBooks } from "../services/book.service";

export function useBooks() {
    return useQuery({
        queryKey: ["library", "books", 1],
        queryFn: ({ signal }) => getBooks(signal),
    });
}