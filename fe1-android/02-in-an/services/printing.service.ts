import axios from "axios";
import { File as ExpoFile, Paths, UploadType } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import api from "../../src/shared/api/client";
import { getApiErrorMessage } from "../../src/shared/api/error";
import { env } from "../../src/shared/config/env";
import { getTokens } from "../../src/shared/storage/tokenStorage";
import {
    buildMockDriveFile,
    buildMockJob,
    buildMockMergedFile,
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
    GoogleDriveImportPayload,
    IncidentReportPayload,
    IncidentReportResult,
    LocalPickFile,
    PrintFile,
    PrintFilePreview,
    PrintJob,
    PrintPaymentInfo,
    PrintQuote,
    PrintQuotePayload,
    ReleaseJobsPayload,
    ReleaseJobsResponse,
    SupportTicketApiResponse,
} from "../types/printing";

const MAX_MB = 50;
const MAX_MERGE_IMAGES = 30;
const PAYMENT_CACHE_KEY = "smart_lib_print_payment_cache";

const ALLOWED_MIME = [
    "application/pdf",
    "image/png",
    "image/jpeg",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
];

const IMAGE_MIME = ["image/jpeg", "image/png"];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val: string | null | undefined): val is string {
    return Boolean(val && UUID_REGEX.test(val.trim()));
}

export function makeIdemKey() {
    return "idem-" + Date.now() + "-" + Math.random().toString(36).slice(2, 10);
}

export function formatMoney(n: number) {
    return n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "đ";
}

export function guessMimeType(fileName: string, rawType?: string | null): string {
    if (rawType && ALLOWED_MIME.includes(rawType)) {
        return rawType;
    }
    if (rawType === "image/jpg") {
        return "image/jpeg";
    }
    const lower = fileName.toLowerCase();
    if (lower.endsWith(".pdf")) return "application/pdf";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
    if (lower.endsWith(".docx")) {
        return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    }
    if (lower.endsWith(".doc")) return "application/msword";
    return rawType || "application/octet-stream";
}

export function getRejectReasonText(reason: string | null): string {
    switch (reason) {
        case "INFECTED":
            return "File bị từ chối do phát hiện nghi vấn mã độc/virus.";
        case "FILE_TYPE_MISMATCH":
            return "Nội dung file không khớp với định dạng khai báo.";
        case "FILE_CORRUPTED":
            return "File bị lỗi hoặc hỏng cấu trúc, không đọc được.";
        case "FILE_TOO_LARGE":
            return `File vượt quá giới hạn tối đa ${MAX_MB} MB.`;
        case "FILE_NOT_UPLOADED":
            return "File chưa được tải lên thành công, vui lòng thử lại.";
        case "SCAN_UNAVAILABLE":
            return "Hệ thống quét virus tạm thời chưa sẵn sàng, vui lòng thử lại sau.";
        case "CONVERTER_NOT_CONFIGURED":
            return "Hệ thống chưa hỗ trợ chuyển đổi file Word lúc này, hãy thử file PDF.";
        case "PDF_UNREADABLE":
            return "Không đọc được số trang PDF (file có thể bị khóa mật khẩu hoặc hỏng).";
        case "PDF_EMPTY":
            return "Tài liệu không có trang nào để in.";
        case "PROCESSING_FAILED":
            return "Máy chủ xử lý tài liệu thất bại, vui lòng thử tải lại.";
        default:
            return reason
                ? `Tài liệu bị hệ thống từ chối (${reason}).`
                : "Tài liệu bị hệ thống từ chối, vui lòng chọn file khác.";
    }
}

export function getSkipReasonText(reason: string): string {
    switch (reason) {
        case "PRINTER_NO_COLOR":
            return "Máy in này không hỗ trợ in màu";
        case "PRINTER_NO_A3":
            return "Máy in này không hỗ trợ khổ A3";
        case "JOB_NOT_RELEASABLE":
            return "Lệnh không còn ở trạng thái chờ in";
        case "DISPATCH_FAILED":
            return "Không gửi được lệnh xuống máy in";
        default:
            return reason;
    }
}

export function getPrintErrorCode(err: unknown): string | null {
    if (axios.isAxiosError(err)) {
        const code = err.response?.data?.code;
        if (typeof code === "string" && code.length > 0) {
            return code;
        }
        return null;
    }
    if (err && typeof err === "object" && "code" in err) {
        const code = (err as { code?: unknown }).code;
        if (typeof code === "string") return code;
    }
    return null;
}

export function getPrintError(err: unknown): string {
    if (axios.isAxiosError(err)) {
        const data = err.response?.data as
            | {
                  code?: string;
                  message?: string;
                  details?: { skipped?: { code: string; reason: string }[] };
              }
            | undefined;

        if (
            data?.code === "NOTHING_RELEASED" &&
            Array.isArray(data.details?.skipped) &&
            data.details.skipped.length > 0
        ) {
            const detailText = data.details.skipped
                .map((s) => `#${s.code}: ${getSkipReasonText(s.reason)}`)
                .join("; ");
            return `Không nhả được lệnh nào (${detailText}).`;
        }

        if (typeof data?.message === "string" && data.message.length > 0) {
            return data.message;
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
        return "File không hợp lệ hoặc không đọc được dung lượng";
    }
    if (file.size > MAX_MB * 1024 * 1024) {
        return `File quá lớn, tối đa ${MAX_MB} MB`;
    }
    return null;
}

// doc kich thuoc file that bang expo-file-system tren Android khi picker/camera khong tra size
export async function resolveLocalFile(
    file: LocalPickFile
): Promise<LocalPickFile> {
    const fixedType = guessMimeType(file.name, file.type);
    let finalSize = file.size;

    if (Platform.OS !== "web" && file.uri && finalSize <= 0) {
        try {
            const localFile = new ExpoFile(file.uri);
            if (localFile.exists && localFile.size > 0) {
                finalSize = localFile.size;
            }
        } catch {
            // giu nguyen size neu khong doc duoc qua FileSystem
        }
    }

    if (finalSize <= 0 && file.blob) {
        finalSize = file.blob.size;
    }

    return {
        ...file,
        type: fixedType,
        size: finalSize,
    };
}

// luu tam thong tin payment de tiep tuc thanh toan sau khi tat mo lai app
async function readPaymentCache(): Promise<Record<string, PrintPaymentInfo>> {
    try {
        if (Platform.OS === "web") {
            if (typeof window === "undefined" || !window.localStorage) {
                return {};
            }
            const raw = window.localStorage.getItem(PAYMENT_CACHE_KEY);
            return raw ? (JSON.parse(raw) as Record<string, PrintPaymentInfo>) : {};
        }
        const raw = await SecureStore.getItemAsync(PAYMENT_CACHE_KEY);
        return raw ? (JSON.parse(raw) as Record<string, PrintPaymentInfo>) : {};
    } catch {
        return {};
    }
}

async function writePaymentCache(cache: Record<string, PrintPaymentInfo>) {
    try {
        const text = JSON.stringify(cache);
        if (Platform.OS === "web") {
            if (typeof window !== "undefined" && window.localStorage) {
                window.localStorage.setItem(PAYMENT_CACHE_KEY, text);
            }
            return;
        }
        await SecureStore.setItemAsync(PAYMENT_CACHE_KEY, text);
    } catch {
        // bo qua loi cache cuc bo
    }
}

export async function savePendingPayment(
    jobId: string,
    payment: PrintPaymentInfo
) {
    const cache = await readPaymentCache();
    cache[jobId] = payment;
    await writePaymentCache(cache);
}

export async function loadPendingPayment(
    jobId: string
): Promise<PrintPaymentInfo | null> {
    const cache = await readPaymentCache();
    const item = cache[jobId];
    if (!item) return null;
    if (Date.parse(item.expires_at) <= Date.now()) {
        delete cache[jobId];
        await writePaymentCache(cache);
        return null;
    }
    return item;
}

export async function clearPendingPayment(jobId: string) {
    const cache = await readPaymentCache();
    if (!cache[jobId]) return;
    delete cache[jobId];
    await writePaymentCache(cache);
}

// chuan bi headers S3: gui day du upload_headers cua BE1, tuyet doi bo Authorization
function buildS3Headers(
    uploadHeaders: Record<string, string> | undefined,
    fallbackContentType: string
): Record<string, string> {
    const headers: Record<string, string> = {};
    if (uploadHeaders) {
        for (const [key, val] of Object.entries(uploadHeaders)) {
            if (key.toLowerCase() === "authorization") continue;
            if (typeof val === "string" && val.length > 0) {
                headers[key] = val;
            }
        }
    }
    if (!headers["Content-Type"] && !headers["content-type"]) {
        headers["Content-Type"] = fallbackContentType;
    }
    return headers;
}

async function putFileToS3(
    uploadUrl: string,
    uploadHeaders: Record<string, string> | undefined,
    file: LocalPickFile
) {
    const headers = buildS3Headers(uploadHeaders, file.type);

    // tren Android dung expo-file-system upload binary thang len S3 (khong dinh Bearer token)
    if (Platform.OS !== "web" && file.uri && !file.blob) {
        const localFile = new ExpoFile(file.uri);
        if (!localFile.exists) {
            throw new Error("Không tìm thấy file trên thiết bị để tải lên");
        }
        const uploadRes = await localFile.upload(uploadUrl, {
            httpMethod: "PUT",
            uploadType: UploadType.BINARY_CONTENT,
            headers,
        });
        if (uploadRes.status < 200 || uploadRes.status >= 300) {
            throw new Error(
                `Tải file lên kho lưu trữ thất bại (HTTP ${uploadRes.status})`
            );
        }
        return;
    }

    let bodyData: Blob | null = file.blob ?? null;
    if (!bodyData && file.uri) {
        const fetched = await fetch(file.uri);
        bodyData = await fetched.blob();
    }
    if (!bodyData) {
        throw new Error("Không đọc được nội dung file để tải lên");
    }

    // dung axios.create rieng de khong bi dinh Authorization cua shared api
    const s3Client = axios.create();
    await s3Client.put(uploadUrl, bodyData, { headers });
}

async function pollFileUntilDone(
    fileId: string,
    initial: PrintFile,
    onStep?: (stepText: string) => void
): Promise<PrintFile> {
    let detail = initial;
    for (let i = 0; i < 25 && detail.status === "PROCESSING"; i++) {
        onStep?.("Đang quét virus, chuyển PDF và đếm trang...");
        await sleep(1200);
        const pollRes = await api.get<PrintFile>(`/print-files/${fileId}`);
        detail = pollRes.data;
    }
    return detail;
}

export async function getPrintFileDetail(fileId: string): Promise<PrintFile> {
    if (env.dataMode === "mock") {
        const found = mockFilesList.find((f) => f.id === fileId);
        if (!found) throw new Error("Không tìm thấy tài liệu");
        return { ...found };
    }
    const res = await api.get<PrintFile>(`/print-files/${fileId}`);
    return res.data;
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

// UC-11: xin presigned url -> put s3 day du upload_headers khong bearer -> bao complete -> poll
export async function uploadPrintFile(
    rawFile: LocalPickFile,
    onStep?: (stepText: string) => void
): Promise<PrintFile> {
    const file = await resolveLocalFile(rawFile);
    const checkErr = checkFileBeforeUpload(file);
    if (checkErr) {
        throw new Error(checkErr);
    }

    if (env.dataMode === "mock") {
        onStep?.("Đang tải file lên kho...");
        await sleep(350);
        onStep?.("Đang quét virus và đếm trang...");
        await sleep(400);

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

    onStep?.("Đang tải file lên kho lưu trữ...");
    await putFileToS3(upload_url, upload_headers, file);

    onStep?.("Đang gửi máy chủ kiểm tra và chuyển PDF...");
    const completeRes = await api.post<PrintFile>(
        `/print-files/${file_id}/complete`
    );

    return pollFileUntilDone(file_id, completeRes.data, onStep);
}

// UC-11: tai tung anh len S3 roi goi POST /print-files/merge-images de gop thanh 1 file PDF
export async function uploadAndMergeImages(
    rawFiles: LocalPickFile[],
    originalName?: string,
    onStep?: (stepText: string) => void
): Promise<PrintFile> {
    if (rawFiles.length < 2) {
        throw new Error("Cần chọn ít nhất 2 ảnh để gộp thành PDF");
    }
    if (rawFiles.length > MAX_MERGE_IMAGES) {
        throw new Error(`Chỉ hỗ trợ gộp tối đa ${MAX_MERGE_IMAGES} ảnh một lần`);
    }

    const files: LocalPickFile[] = [];
    let totalBytes = 0;
    for (let i = 0; i < rawFiles.length; i++) {
        const resolved = await resolveLocalFile(rawFiles[i]);
        if (!IMAGE_MIME.includes(resolved.type)) {
            throw new Error(
                `Tệp "${resolved.name}" không phải ảnh JPG/PNG nên không thể gộp`
            );
        }
        if (resolved.size <= 0) {
            throw new Error(`Ảnh "${resolved.name}" không hợp lệ`);
        }
        totalBytes += resolved.size;
        files.push(resolved);
    }

    if (totalBytes > MAX_MB * 1024 * 1024) {
        throw new Error(`Tổng dung lượng các ảnh vượt quá ${MAX_MB} MB`);
    }

    if (env.dataMode === "mock") {
        onStep?.(`Đang tải ${files.length} ảnh lên...`);
        await sleep(350);
        onStep?.("Đang gộp các ảnh thành một tệp PDF...");
        await sleep(400);
        return buildMockMergedFile(files, originalName);
    }

    const uploadedIds: string[] = [];
    for (let i = 0; i < files.length; i++) {
        const img = files[i];
        onStep?.(`Đang tải ảnh ${i + 1}/${files.length}...`);
        const initRes = await api.post<CreatePrintFileResponse>("/print-files", {
            original_name: img.name,
            content_type: img.type,
            size_bytes: img.size,
            source: img.source,
        });
        await putFileToS3(
            initRes.data.upload_url,
            initRes.data.upload_headers,
            img
        );
        uploadedIds.push(initRes.data.file_id);
    }

    onStep?.("Đang gộp các ảnh thành PDF trên máy chủ...");
    const mergedName =
        originalName?.trim() || `Anh_gop_${files.length}_trang.pdf`;
    const mergeRes = await api.post<PrintFile>("/print-files/merge-images", {
        file_ids: uploadedIds,
        original_name: mergedName,
    });

    return pollFileUntilDone(mergeRes.data.id, mergeRes.data, onStep);
}

export function getGoogleDriveClientId(): string {
    return (process.env.EXPO_PUBLIC_GOOGLE_DRIVE_CLIENT_ID ?? "").trim();
}

// UC-11: nhap file tu Google Drive qua POST /print-files/google-drive
export async function importFromGoogleDrive(
    payload: GoogleDriveImportPayload,
    onStep?: (stepText: string) => void
): Promise<PrintFile> {
    const fileId = payload.drive_file_id.trim();
    const token = payload.access_token.trim();

    if (!fileId) {
        throw new Error("Vui lòng nhập mã tệp (File ID) hoặc liên kết Google Drive");
    }

    if (env.dataMode === "mock") {
        onStep?.("Đang nhập tài liệu từ Google Drive...");
        await sleep(450);
        return buildMockDriveFile(fileId, payload.original_name);
    }

    if (!token) {
        throw new Error("Thiếu Google Drive access token (cần đăng nhập OAuth)");
    }

    onStep?.("Đang tải và chuyển PDF từ Google Drive...");
    const res = await api.post<PrintFile>("/print-files/google-drive", {
        drive_file_id: fileId,
        access_token: token,
        original_name: payload.original_name?.trim() || null,
    });

    return pollFileUntilDone(res.data.id, res.data, onStep);
}

export function extractDriveFileId(input: string): string {
    const trimmed = input.trim();
    const byPath = trimmed.match(/\/d\/([a-zA-Z0-9_-]+)/);
    if (byPath?.[1]) return byPath[1];
    const byQuery = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (byQuery?.[1]) return byQuery[1];
    return trimmed;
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

// mo xem truoc PDF that: tai ve cache bang expo-file-system va mo native preview tren Android, fallback browser
export async function openRealPdfPreview(fileId: string): Promise<string> {
    const data = await getPrintFilePreview(fileId);
    if (env.dataMode === "mock") {
        return data.url;
    }

    if (Platform.OS !== "web") {
        try {
            const target = new ExpoFile(Paths.cache, `preview_${fileId}.pdf`);
            const downloaded = await ExpoFile.downloadFileAsync(
                data.url,
                target,
                { idempotent: true }
            );
            const ok = await downloaded.canPreview();
            if (ok) {
                await downloaded.preview({
                    mimeType: "application/pdf",
                    title: "Xem trước bản in PDF",
                });
                return data.url;
            }
        } catch {
            // fallback mo bang trinh duyet trong app
        }
    }

    await WebBrowser.openBrowserAsync(data.url);
    return data.url;
}

export async function getPrintQuote(
    payload: PrintQuotePayload
): Promise<PrintQuote> {
    if (env.dataMode === "mock") {
        await sleep(180);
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
        await sleep(220);
        const job = buildMockJob(quoteId, idempotencyKey);
        if (job.payment) {
            await savePendingPayment(job.id, job.payment);
        }
        return job;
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
    if (res.data.payment) {
        await savePendingPayment(res.data.id, res.data.payment);
    }
    return res.data;
}

export async function retryHoldPrintJob(jobId: string): Promise<PrintJob> {
    if (env.dataMode === "mock") {
        const found = mockJobsList.find((j) => j.id === jobId);
        if (!found) throw new Error("Không tìm thấy lệnh in");
        found.status = "HELD";
        return { ...found };
    }
    const res = await api.post<PrintJob>(`/print-jobs/${jobId}/retry-hold`);
    return res.data;
}

export async function getMyPrintJobs(
    status?: string,
    signal?: AbortSignal
): Promise<PrintJob[]> {
    if (env.dataMode === "mock") {
        await sleep(120);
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
        await sleep(100);
        const found = mockJobsList.find(
            (j) => j.id === jobId || j.code === jobId
        );
        if (!found) throw new Error("Không tìm thấy lệnh in");
        return { ...found };
    }
    const res = await api.get<PrintJob>(`/print-jobs/${jobId}`, { signal });
    const job = res.data;

    // BE1 chi_tiet hien chua tra payment cho lenh AWAITING_PAYMENT cu -> gan lai cache cuc bo neu con han
    if (job.status === "AWAITING_PAYMENT") {
        if (job.payment) {
            await savePendingPayment(job.id, job.payment);
        } else {
            const cached = await loadPendingPayment(job.id);
            if (cached) {
                return {
                    ...job,
                    payment: cached,
                    payment_ref: job.payment_ref ?? cached.payment_ref,
                };
            }
        }
    } else {
        await clearPendingPayment(job.id);
    }

    return job;
}

export async function cancelPrintJob(jobId: string): Promise<PrintJob> {
    if (env.dataMode === "mock") {
        await sleep(180);
        await clearPendingPayment(jobId);
        return mockCancelJobById(jobId);
    }
    const res = await api.post<PrintJob>(`/print-jobs/${jobId}/cancel`);
    await clearPendingPayment(jobId);
    return res.data;
}

export async function releasePrintJobs(
    payload: ReleaseJobsPayload,
    idempotencyKey: string
): Promise<ReleaseJobsResponse> {
    if (env.dataMode === "mock") {
        await sleep(220);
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

function getBe2BaseUrl(): string {
    const raw =
        process.env.EXPO_PUBLIC_BE2_BASE_URL?.trim() ||
        env.apiBaseUrl.trim();
    return raw.replace(/\/+$/, "");
}

// UC-19: goi API that POST /support-tickets cua BE2 (khong bao gio gui noi dung file in)
export async function submitIncidentReport(
    payload: IncidentReportPayload
): Promise<IncidentReportResult> {
    if (env.dataMode === "mock") {
        await sleep(220);
        const mockId = "00000000-0000-4000-8000-" + Date.now().toString().slice(-12);
        return {
            ticket_id: mockId,
            ticket_code: "SC-" + mockId.slice(-6).toUpperCase(),
            job_code: payload.job_code,
            payment_ref: payload.payment_ref ?? null,
            occurred_at: payload.occurred_at,
            status: "OPEN",
            level: 1,
        };
    }

    const be2Base = getBe2BaseUrl();
    if (!be2Base) {
        throw new Error(
            "Chưa cấu hình địa chỉ BE2 (EXPO_PUBLIC_BE2_BASE_URL) để gửi phiếu sự cố"
        );
    }

    const tokens = await getTokens();
    if (!tokens?.accessToken) {
        throw new Error("Vui lòng đăng nhập lại trước khi gửi phiếu sự cố");
    }

    // BE2 hien nhan jobId/paymentId (UUID); gui kem jobCode/category/description de thong nhat mo rong sau
    // tuyet doi khong gui file_id, ten file hay noi dung file
    const requestBody = {
        jobId: isUuid(payload.job_id) ? payload.job_id : null,
        paymentId: isUuid(payload.payment_ref) ? payload.payment_ref : null,
        jobCode: payload.job_code,
        paymentRef: payload.payment_ref ?? null,
        category: payload.category,
        description: payload.description,
        occurredAt: payload.occurred_at,
    };

    const res = await axios.post<SupportTicketApiResponse>(
        `${be2Base}/support-tickets`,
        requestBody,
        {
            timeout: 15000,
            headers: {
                Accept: "application/json",
                "Content-Type": "application/json",
                Authorization: `Bearer ${tokens.accessToken}`,
            },
        }
    );

    const data = res.data;
    return {
        ticket_id: data.id,
        ticket_code: "SC-" + data.id.replace(/-/g, "").slice(0, 8).toUpperCase(),
        job_code: payload.job_code,
        payment_ref: payload.payment_ref ?? data.paymentId ?? null,
        occurred_at: data.createdAt || payload.occurred_at,
        status: data.status || "OPEN",
        level: data.level ?? 1,
    };
}
