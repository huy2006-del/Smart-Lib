export type PrintFileSource = "UPLOAD" | "CAMERA" | "GOOGLE_DRIVE";

export type PrintFileStatus =
    | "UPLOADING"
    | "PROCESSING"
    | "READY"
    | "REJECTED"
    | "DELETED";

export type PaperSize = "A4" | "A3";
export type ColorMode = "BW" | "COLOR";

export type PrintJobStatus =
    | "AWAITING_PAYMENT"
    | "PENDING_HOLD"
    | "HOLD_FAILED"
    | "HELD"
    | "RELEASED"
    | "PRINTING"
    | "COMPLETED"
    | "PARTIAL"
    | "EXPIRED"
    | "CANCELLED";

export type CampusItem = {
    id: string;
    code: string;
    name: string;
};

export type FreeQuotaInfo = {
    year_month: string;
    granted: number;
    used: number;
    held: number;
    remaining: number;
    eligible: boolean;
};

export type ActiveIncident = {
    id: string;
    scope: "ALL" | "CAMPUS";
    campus_id: string | null;
    reason: string;
    per_user_sheet_limit: number;
    started_at: string;
    auto_end_at: string;
    ended_at: string | null;
};

export type CreatePrintFilePayload = {
    original_name: string;
    content_type: string;
    size_bytes: number;
    source?: PrintFileSource;
};

export type CreatePrintFileResponse = {
    file_id: string;
    upload_url: string;
    upload_method: "PUT";
    upload_headers: Record<string, string>;
    delete_after: string;
};

export type MergeImagesPayload = {
    file_ids: string[];
    original_name?: string;
};

export type GoogleDriveImportPayload = {
    drive_file_id: string;
    access_token: string;
    original_name?: string | null;
};

export type PrintFile = {
    id: string;
    original_name: string;
    content_type: string;
    size_bytes: number;
    source: PrintFileSource;
    status: PrintFileStatus;
    page_count: number | null;
    scan_status: string;
    reject_reason: string | null;
    delete_after: string;
};

export type PrintFilePreview = {
    url: string;
    expires_in: number;
};

export type PrintQuotePayload = {
    file_id: string;
    campus_id: string;
    copies: number;
    paper_size: PaperSize;
    color: ColorMode;
    duplex: boolean;
    page_range?: string | null;
};

export type PrintQuote = {
    quote_id: string;
    pages_selected: number;
    sheets: number;
    free_sheets: number;
    paid_sheets: number;
    unit_price: number;
    total: number;
    incident_mode: boolean;
    free_quota: {
        year_month: string;
        granted: number;
        remaining: number;
    } | null;
    expires_at: string;
};

// payment object BE tra ve khi lenh co phi, giu dung dang de TV4 thanh toan
export type PrintPaymentInfo = {
    payment_ref: string;
    pay_url: string | null;
    qr_content: string | null;
    expires_at: string;
};

export type PrintJobEvent = {
    event_id: string;
    event_type: string;
    sheets: number;
    detail: string | null;
    occurred_at: string;
};

export type PrintJob = {
    id: string;
    code: string;
    status: PrintJobStatus;
    status_reason: string | null;
    campus_id: string;
    printer_id: string | null;
    printer_name: string | null;
    file_id: string;
    original_name: string | null;
    copies: number;
    paper_size: PaperSize;
    color: ColorMode;
    duplex: boolean;
    page_range: string | null;
    sheets_planned: number;
    sheets_printed: number;
    free_sheets_held: number;
    free_sheets_used: number;
    unit_price: number;
    amount_held: number;
    amount_captured: number;
    payment_mode: string;
    amount_paid: number;
    amount_refunded: number;
    incident_mode: boolean;
    expires_at: string | null;
    released_at: string | null;
    finished_at: string | null;
    created_at: string | null;
    payment?: PrintPaymentInfo | null;
    payment_ref?: string | null;
    events?: PrintJobEvent[];
};

export type ReleaseJobsPayload = {
    printer_qr: string;
    job_ids?: string[];
};

export type ReleaseJobsResponse = {
    printer: {
        id: string;
        name: string;
    };
    released: {
        id: string;
        code: string;
        sheets: number;
    }[];
    skipped: {
        id: string;
        code: string;
        reason: string;
    }[];
};

// UC-19: bao su co chi gui thong tin giao dich/lenh, khong gui noi dung file
export type IncidentReportPayload = {
    job_id: string;
    job_code: string;
    payment_ref?: string | null;
    occurred_at: string;
    category: string;
    description: string;
};

export type SupportTicketApiResponse = {
    id: string;
    userId: string;
    jobId: string | null;
    paymentId: string | null;
    assigneeId: string | null;
    level: number;
    status: string;
    createdAt: string;
};

export type IncidentReportResult = {
    ticket_id: string;
    ticket_code: string;
    job_code: string;
    payment_ref: string | null;
    occurred_at: string;
    status: string;
    level: number;
};

export type LocalPickFile = {
    name: string;
    type: string;
    size: number;
    source: PrintFileSource;
    blob?: Blob;
    uri?: string;
    mockPages?: number;
    mockReject?: string;
};
