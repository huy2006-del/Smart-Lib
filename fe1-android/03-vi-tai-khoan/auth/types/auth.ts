export type AuthRole = "student" | "lecturer";

export type AccountStatus =
    | "ACTIVE"
    | "LOCKED"
    | "GRADUATED"
    | "INACTIVE"
    | "ANONYMIZED";

export type AuthErrorCode =
    | "CANCELLED"
    | "DOMAIN_NOT_ALLOWED"
    | "ACCOUNT_LOCKED"
    | "SESSION_EXPIRED"
    | "NETWORK_ERROR"
    | "NOT_CONFIGURED"
    | "UNKNOWN";

export type MockLoginScenario =
    | "SUCCESS_STUDENT"
    | "SUCCESS_LECTURER"
    | "CANCELLED"
    | "DOMAIN_NOT_ALLOWED"
    | "ACCOUNT_LOCKED"
    | "SESSION_EXPIRED";

export type BackendUser = {
    id: string;
    student_code: string | null;
    email: string;
    full_name: string;
    user_group: string;
    status: AccountStatus | string;
    home_campus_id: string | null;
    created_at: string;
    last_synced_at: string | null;
    google_subject: string | null;
    inactive_since: string | null;
    anonymized_at: string | null;
};

export type BackendPermissions = {
    user: BackendUser;
    role: string | null;
    can_borrow: boolean;
    can_print: boolean;
    consent_required: boolean;
    consent_version: string;
};

export type SessionResponse = BackendPermissions & {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    mfa_required: boolean;
    mfa_enrolled: boolean | null;
};

export type UserCard = {
    id: string;
    card_type: "MAGNETIC" | "NFC" | "BARCODE" | string;
    card_value: string;
    active: boolean;
};

export type UserProfile = BackendPermissions & {
    campus_ids: string[];
    cards: UserCard[];
    borrow_block_reasons: string[];
};

export type ConsentAcceptResponse = {
    accepted: boolean;
    consent_version: string;
};

export type ConsentWithdrawResponse = {
    withdrawn: boolean;
    can_borrow: boolean;
    can_print: boolean;
};

export type QrTokenResponse = {
    qr_payload: string;
    expires_at: string;
    ttl_seconds: number;
};

export type DataRequestKind = "DELETE" | "CORRECT";
export type DataRequestStatus = "PENDING" | "DONE" | "REJECTED";

export type DataRequestItem = {
    id: string;
    kind: DataRequestKind | "EXPORT" | "WITHDRAW_CONSENT" | string;
    status: DataRequestStatus | string;
    reason: string | null;
    note: string | null;
    created_at: string;
    processed_at: string | null;
};

export type CreateDataRequestPayload = {
    kind: DataRequestKind;
    reason?: string;
};

export type DataExportProfile = {
    id: string;
    student_code: string | null;
    email: string;
    full_name: string;
    user_group: string;
    status: string;
    home_campus_id: string | null;
    created_at: string;
    last_synced_at: string | null;
};

export type DataExportResponse = {
    generated_at: string;
    profile: DataExportProfile | null;
    cards: {
        card_type: string;
        card_value: string;
        active: boolean;
        created_at: string;
    }[];
    consents: {
        consent_version: string;
        accepted_at: string;
        withdrawn_at: string | null;
    }[];
    loans: {
        borrowed_at: string;
        due_date: string;
        returned_at: string | null;
        renew_count: number;
        channel: string;
        title: string;
        barcode: string;
    }[];
    reservations: {
        status: string;
        created_at: string;
        title: string;
    }[];
    fines: {
        fine_type: string;
        amount: number;
        status: string;
        created_at: string;
    }[];
    print_jobs: {
        code: string;
        status: string;
        sheets_planned: number;
        sheets_printed: number;
        amount_captured: number;
        amount_refunded: number;
        created_at: string;
    }[];
    print_files: {
        id: string;
        original_name: string;
        content_type: string;
        size_bytes: number;
        source: string;
        status: string;
        page_count: number | null;
        scan_status: string;
        reject_reason: string | null;
        created_at: string;
        deleted_at: string | null;
    }[];
    free_quotas: {
        year_month: string;
        granted: number;
        used: number;
        held: number;
    }[];
    print_refunds: {
        job_id: string;
        amount: number;
        free_sheets: number;
        reason: string;
        has_error_log: boolean;
        transfer_status: string;
        created_at: string;
    }[];
    notifications: {
        kind: string;
        ref_id: string;
        sent_at: string;
    }[];
    data_requests: {
        kind: string;
        status: string;
        created_at: string;
        processed_at: string | null;
    }[];
    retention: Record<string, number>;
};

export type ApiErrorPayload = {
    code?: string;
    message?: string;
    details?: Record<string, unknown> | null;
};

export type AuthUserSummary = {
    id: string;
    name: string;
    fullName: string;
    email: string;
    studentCode: string | null;
    role: AuthRole;
    backendRole: string | null;
    userGroup: string;
    status: AccountStatus | string;
    canBorrow: boolean;
    canPrint: boolean;
    consentRequired: boolean;
    consentVersion: string;
};
