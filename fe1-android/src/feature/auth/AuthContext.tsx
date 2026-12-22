import {
    createContext,
    useContext,
    useState,
    type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { env } from "../../shared/config/env";

type User = {
    name: string;
    role: "student" | "lecturer";
};

type AuthContextType = {
    user: User | null;
    signInMock: (role: User["role"]) => void;
    signOut: () => void;
};

const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({
    children,
}: {
    children: ReactNode;
}) {
    const queryClient = useQueryClient();
    const [user, setUser] = useState<User | null>(null);

    function signInMock(role: User["role"]) {
        if (env.dataMode !== "mock") {
            throw new Error("Chỉ được sử dụng trong chế độ mock");
        }

        setUser({
            name: role === "student" ? "Minh Anh" : "Giảng viên demo",
            role,
        });
    }

    function signOut() {
        queryClient.clear();
        setUser(null);
    }

    return (
        <AuthContext.Provider value={{ user, signInMock, signOut }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error("useAuth phải nằm trong AuthProvider");
    }

    return context;
}