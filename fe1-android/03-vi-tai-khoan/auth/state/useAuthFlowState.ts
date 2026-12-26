import { useState } from "react";
import type { DataRequestKind } from "../types/auth";

export type ProfileTab = "overview" | "consent" | "data";

export function useAuthFlowState() {
    const [activeTab, setActiveTab] = useState<ProfileTab>("overview");
    const [requestKind, setRequestKind] = useState<DataRequestKind>("DELETE");
    const [requestReason, setRequestReason] = useState("");

    return {
        activeTab,
        setActiveTab,
        requestKind,
        setRequestKind,
        requestReason,
        setRequestReason,
    };
}
