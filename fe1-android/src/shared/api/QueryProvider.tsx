import { useState, type ReactNode } from "react";
import {
    QueryClient,
    QueryClientProvider,
} from "@tanstack/react-query";

export default function QueryProvider({
    children,
}: {
    children: ReactNode;
}) {
    const [queryClient] = useState(
        () =>
            new QueryClient({
                defaultOptions: {
                    queries: {
                        staleTime: 30000,
                        retry: false,
                    },
                },
            })
    );

    return (
        <QueryClientProvider client= { queryClient } >
        { children }
        </QueryClientProvider>
    );
}