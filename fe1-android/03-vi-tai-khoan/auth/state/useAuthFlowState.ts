import { useState } from "react";

export type ProfileSheet = "none" | "qr" | "consent" | "data";

export function useAuthFlowState() {
    const [activeSheet, setActiveSheet] = useState<ProfileSheet>("none");
    const [deleteReason, setDeleteReason] = useState("");

    return {
        activeSheet,
        setActiveSheet,
        deleteReason,
        setDeleteReason,
    };
}
