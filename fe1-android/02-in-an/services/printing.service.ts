import axios from "axios";
import api from "../../src/shared/api/client";
import { getApiErrorMessage } from "../../src/shared/api/error";
import { env } from "../../src/shared/config/env";
import {
    buildMockJob,
    buildMockQuote,
    getMockActiveIncident,
    mockCampuses,
    mockCancelJobById,
    mockFilesList,
    mockFreeQuota,
    mockJobsList,
    mockReleaseByQr,
    mockWifiOk,
} from "../mocks/printing.mock";
import type {
    ActiveIncident,
    CampusItem,
    CreatePrintFileResponse,
    FreeQuotaInfo,
    IncidentReportPayload,
    IncidentReportResult,
    LocalPickFile,
    PrintFile,
    PrintFilePreview,
    PrintJob,
    PrintQuote,
    PrintQuotePayload,
    ReleaseJobsPayload,
    ReleaseJobsResponse,
} from "../types/printing";

const MAX_MB = 50;
const ALLOWED_MIME = [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function makeIdemKey() {
    return "idem-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
}

export function formatMoney(n: number) {
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "đ";
}

export function getPrintError(err: unknown): string {
    if (axios.isAxiosError(err)) {
        const msg = err.response?.data?.message;
        if (typeof msg === "string" && msg.length > 0) {
            return msg;
        }
        return getApiErrorMessage(err);
    }
    if (err instanceof Error && err.message) {
        return err.message;
    }
    return "Có lỗi xảy ra, vui lòng thử lại";
}

export function checkFileBeforeUpload(file: LocalPickFile): string | null {
    if (!ALLOWED_MIME.includes(file.type)) {
        return "Chỉ hỗ trợ file PDF, Word (.doc, .docx) và ảnh JPG/PNG";
    }
    if (file.size <= 0) {
        return "File không hợp lệ";
    }
    if (file.size > MAX_MB * 1024 * 1024) {
        return `File quá lớn, tối đa ${MAX_MB} MB`;
    }
    return null;
}

export async function getCampuses(signal?: AbortSignal): Promise<CampusItem[]> {
    if (env.dataMode === "mock") {
        return mockCampuses;
    }
    const res = await api.get<CampusItem[]>("/campuses", { signal });
    return res.data;
}

export async function getCurrentWifiCampus(signal?: AbortSignal): Promise<{
    in_library_network: boolean;
    campus: CampusItem | null;
}> {
    if (env.dataMode === "mock") {
        return {
            in_library_network: mockWifiOk,
            campus: mockWifiOk ? mockCampuses[0] : null,
        };
    }
    const res = await api.get("/campuses/current", { signal });
    return res.data;
}

export async function getFreeQuota(signal?: AbortSignal): Promise<FreeQuotaInfo> {
    if (env.dataMode === "mock") {
        return { ...mockFreeQuota };
    }
    const res = await api.get<FreeQuotaInfo>("/me/free-quota", { signal });
    return res.data;
}

export async function getActiveIncident(
    campusId: string,
    signal?: AbortSignal
): Promise<ActiveIncident | null> {
    if (!campusId) return null;
    if (env.dataMode === "mock") {
        return getMockActiveIncident(campusId);
    }
    const res = await api.get<ActiveIncident | null>("/incidents/active", {
        params: { campus_id: campusId },
        signal,
    });
    return res.data;
}

// UC-11: xin presigned url -> put s3 khong gan bearer -> bao complete -> cho ready
export async function uploadPrintFile(
    file: LocalPickFile,
    onStep?: (stepText: string) => void
): Promise<PrintFile> {
    const checkErr = checkFileBeforeUpload(file);
    if (checkErr) {
        throw new Error(checkErr);
    }

    if (env.dataMode === "mock") {
        onStep?.("Đang tải file lên kho...");
        await sleep(400);
        onStep?.("Đang quét virus và đếm trang...");
        await sleep(500);

        const id = "file-" + Date.now();
        const isRejected = Boolean(file.mockReject);
        const item: PrintFile = {
            id,
            original_name: file.name,
            content_type: file.type,
            size_bytes: file.size,
            source: file.source,
            status: isRejected ? "REJECTED" : "READY",
            page_count: isRejected ? null : (file.mockPages ?? 5),
            scan_status: file.mockReject === "INFECTED" ? "INFECTED" : "CLEAN",
            reject_reason: file.mockReject ?? null,
            delete_after: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        };
        mockFilesList.unshift(item);
        return item;
    }

    onStep?.("Đang xin liên kết tải lên...");
    const initRes = await api.post<CreatePrintFileResponse>("/print-files", {
        original_name: file.name,
        content_type: file.type,
        size_bytes: file.size,
        source: file.source,
    });

    const { file_id, upload_url, upload_headers } = initRes.data;

    onStep?.("Đang tải file lên S3...");
    let bodyData: Blob | null = file.blob ?? null;
    if (!bodyData && file.uri) {
        const fetched = await fetch(file.uri);
        bodyData = await fetched.blob();
    }
    if (!bodyData) {
        throw new Error("Không đọc được nội dung file để tải lên");
    }

    // put thang len s3 bang axios rieng, khong dung shared api de tranh gui Bearer token
    await axios.put(upload_url, bodyData, {
        headers: {
            "Content-Type": upload_headers["Content-Type"] ?? file.type,
        },
    });

    onStep?.("Đang kiểm tra và chuyển PDF...");
    const completeRes = await api.post<PrintFile>(
        `/print-files/${file_id}/complete`
    );

    // poll toi da vai lan neu BE dang xu ly nen
    let detail = completeRes.data;
    for (let i = 0; i < 15 && detail.status === "PROCESSING"; i++) {
        await sleep(1000);
        const pollRes = await api.get<PrintFile>(`/print-files/${file_id}`);
        detail = pollRes.data;
    }
    return detail;
}

export async function getPrintFilePreview(
    fileId: string
): Promise<PrintFilePreview> {
    if (env.dataMode === "mock") {
        return {
            url: `https://mock-s3.local/preview/${fileId}.pdf`,
            expires_in: 300,
        };
    }
    const res = await api.get<PrintFilePreview>(
        `/print-files/${fileId}/preview`
    );
    return res.data;
}

export async function getPrintQuote(
    payload: PrintQuotePayload
): Promise<PrintQuote> {
    if (env.dataMode === "mock") {
        await sleep(200);
        return buildMockQuote(payload);
    }
    const res = await api.post<PrintQuote>("/print-jobs/quote", payload);
    return res.data;
}

export async function createPrintJob(
    quoteId: string,
    idempotencyKey: string
): Promise<PrintJob> {
    if (env.dataMode === "mock") {
        await sleep(250);
        return buildMockJob(quoteId, idempotencyKey);
    }
    const res = await api.post<PrintJob>(
        "/print-jobs",
        { quote_id: quoteId },
        {
            headers: {
                "Idempotency-Key": idempotencyKey,
            },
        }
    );
    return res.data;
}

export async function getMyPrintJobs(
    status?: string,
    signal?: AbortSignal
): Promise<PrintJob[]> {
    if (env.dataMode === "mock") {
        await sleep(150);
        if (!status) return [...mockJobsList];
        return mockJobsList.filter((j) => j.status === status);
    }
    const res = await api.get<PrintJob[]>("/me/print-jobs", {
        params: status ? { status } : undefined,
        signal,
    });
    return res.data;
}

export async function getPrintJobDetail(
    jobId: string,
    signal?: AbortSignal
): Promise<PrintJob> {
    if (env.dataMode === "mock") {
        await sleep(120);
        const found = mockJobsList.find(
            (j) => j.id === jobId || j.code === jobId
        );
        if (!found) throw new Error("Không tìm thấy lệnh in");
        return { ...found };
    }
    const res = await api.get<PrintJob>(`/print-jobs/${jobId}`, { signal });
    return res.data;
}

export async function cancelPrintJob(jobId: string): Promise<PrintJob> {
    if (env.dataMode === "mock") {
        await sleep(200);
        return mockCancelJobById(jobId);
    }
    const res = await api.post<PrintJob>(`/print-jobs/${jobId}/cancel`);
    return res.data;
}

export async function releasePrintJobs(
    payload: ReleaseJobsPayload,
    idempotencyKey: string
): Promise<ReleaseJobsResponse> {
    if (env.dataMode === "mock") {
        await sleep(250);
        return mockReleaseByQr(payload, idempotencyKey);
    }
    const res = await api.post<ReleaseJobsResponse>(
        "/print-jobs/release",
        payload,
        {
            headers: {
                "Idempotency-Key": idempotencyKey,
            },
        }
    );
    return res.data;
}

// UC-19: api phieu su co cho BE2, khong tra gia khi mode=api
export async function submitIncidentReport(
    payload: IncidentReportPayload
): Promise<IncidentReportResult> {
    if (env.dataMode === "mock") {
        await sleep(250);
        return {
            ticket_code: "SC-" + Math.floor(1000 + Math.random() * 9000),
            job_code: payload.job_code,
            payment_ref: payload.payment_ref ?? null,
            occurred_at: payload.occurred_at,
            status: "OPEN",
        };
    }
    throw new Error(
        "API gửi phiếu sự cố (UC-19) đang chờ BE2 hoàn thiện, hiện chỉ demo được ở chế độ mock."
    );
}
