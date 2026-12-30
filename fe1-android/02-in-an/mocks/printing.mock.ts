import type {
    ActiveIncident,
    CampusItem,
    FreeQuotaInfo,
    LocalPickFile,
    PrintFile,
    PrintJob,
    PrintQuote,
    PrintQuotePayload,
    ReleaseJobsPayload,
    ReleaseJobsResponse,
} from "../types/printing";

export const mockCampuses: CampusItem[] = [
    {
        id: "add4ba1a-be13-58ae-b028-23518b1fb49c",
        code: "CS1",
        name: "Cơ sở 1 - Trung tâm",
    },
    {
        id: "642ddee3-ab47-56e9-b3b6-ad28e89a5765",
        code: "CS2",
        name: "Cơ sở 2",
    },
    {
        id: "c32e6bfd-ab22-5518-835e-9d87afc4ca25",
        code: "CS3",
        name: "Cơ sở 3",
    },
];

// vai file mau de test nhanh tren may ao / web khi chua noi backend
export const sampleFiles: LocalPickFile[] = [
    {
        name: "BaoCao_LapTrinhMang.pdf",
        type: "application/pdf",
        size: 1850000,
        source: "UPLOAD",
        mockPages: 12,
    },
    {
        name: "DonXinNghiHoc.docx",
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: 240000,
        source: "UPLOAD",
        mockPages: 2,
    },
    {
        name: "AnhBaiTap.jpg",
        type: "image/jpeg",
        size: 950000,
        source: "CAMERA",
        mockPages: 1,
    },
    {
        name: "Slide_Drive_Chuong3.pdf",
        type: "application/pdf",
        size: 3200000,
        source: "GOOGLE_DRIVE",
        mockPages: 8,
    },
    {
        name: "File_Loi_Qua50MB.pdf",
        type: "application/pdf",
        size: 55 * 1024 * 1024,
        source: "UPLOAD",
    },
    {
        name: "File_KhongHoTro.zip",
        type: "application/zip",
        size: 500000,
        source: "UPLOAD",
    },
    {
        name: "File_Virus_Test.pdf",
        type: "application/pdf",
        size: 400000,
        source: "UPLOAD",
        mockReject: "INFECTED",
    },
];

function afterHours(h: number) {
    return new Date(Date.now() + h * 60 * 60 * 1000).toISOString();
}

function afterMinutes(m: number) {
    return new Date(Date.now() + m * 60 * 1000).toISOString();
}

function makeMockError(code: string, message: string) {
    const err = new Error(message) as Error & { code?: string };
    err.code = code;
    return err;
}

export let mockFreeQuota: FreeQuotaInfo = {
    year_month: "2026-12",
    granted: 3,
    used: 1,
    held: 0,
    remaining: 2,
    eligible: true,
};

export let mockIncidentEnabled = false;
export let mockWifiOk = true;

export function setMockIncidentEnabled(val: boolean) {
    mockIncidentEnabled = val;
}

export function setMockWifiOk(val: boolean) {
    mockWifiOk = val;
}

export function getMockActiveIncident(campusId: string): ActiveIncident | null {
    if (!mockIncidentEnabled) return null;
    if (campusId !== mockCampuses[0].id) return null;
    return {
        id: "inc-001",
        scope: "CAMPUS",
        campus_id: mockCampuses[0].id,
        reason: "Cổng thanh toán đang bảo trì, hỗ trợ in miễn phí sự cố",
        per_user_sheet_limit: 20,
        started_at: afterHours(-0.5),
        auto_end_at: afterHours(0.5),
        ended_at: null,
    };
}

export const mockFilesList: PrintFile[] = [
    {
        id: "file-001",
        original_name: "BaoCao_TTCS_Nhom5.pdf",
        content_type: "application/pdf",
        size_bytes: 2100000,
        source: "UPLOAD",
        status: "READY",
        page_count: 12,
        scan_status: "CLEAN",
        reject_reason: null,
        delete_after: afterHours(22),
    },
];

export const mockJobsList: PrintJob[] = [
    {
        id: "job-001",
        code: "P-24A81",
        status: "HELD",
        status_reason: null,
        campus_id: mockCampuses[0].id,
        printer_id: null,
        printer_name: null,
        file_id: "file-001",
        original_name: "BaoCao_TTCS_Nhom5.pdf",
        copies: 1,
        paper_size: "A4",
        color: "BW",
        duplex: true,
        page_range: "1-12",
        sheets_planned: 6,
        sheets_printed: 0,
        free_sheets_held: 2,
        free_sheets_used: 0,
        unit_price: 750,
        amount_held: 3000,
        amount_captured: 0,
        payment_mode: "PER_JOB",
        amount_paid: 3000,
        amount_refunded: 0,
        incident_mode: false,
        expires_at: afterHours(22),
        released_at: null,
        finished_at: null,
        created_at: afterHours(-2),
        payment_ref: "pay_24a81",
        events: [],
    },
    {
        id: "job-002",
        code: "P-24B12",
        status: "AWAITING_PAYMENT",
        status_reason: null,
        campus_id: mockCampuses[0].id,
        printer_id: null,
        printer_name: null,
        file_id: "file-001",
        original_name: "Slide_MangMayTinh.pdf",
        copies: 1,
        paper_size: "A4",
        color: "COLOR",
        duplex: false,
        page_range: "1-4",
        sheets_planned: 4,
        sheets_printed: 0,
        free_sheets_held: 0,
        free_sheets_used: 0,
        unit_price: 2000,
        amount_held: 8000,
        amount_captured: 0,
        payment_mode: "PER_JOB",
        amount_paid: 0,
        amount_refunded: 0,
        incident_mode: false,
        expires_at: afterMinutes(14),
        released_at: null,
        finished_at: null,
        created_at: afterMinutes(-1),
        payment_ref: "pay_24b12",
        payment: {
            payment_ref: "pay_24b12",
            pay_url: "https://test-payment.momo.vn/pay/pay_24b12",
            qr_content: "000201010212SMARTLIB8000P24B12",
            expires_at: afterMinutes(14),
        },
        events: [],
    },
    {
        id: "job-003",
        code: "P-23F09",
        status: "COMPLETED",
        status_reason: null,
        campus_id: mockCampuses[0].id,
        printer_id: "prn-cs1-t1-01",
        printer_name: "Tầng 1 - Máy 01",
        file_id: "file-001",
        original_name: "DonXinNghiHoc.docx",
        copies: 1,
        paper_size: "A4",
        color: "BW",
        duplex: true,
        page_range: null,
        sheets_planned: 1,
        sheets_printed: 1,
        free_sheets_held: 1,
        free_sheets_used: 1,
        unit_price: 750,
        amount_held: 0,
        amount_captured: 0,
        payment_mode: "PER_JOB",
        amount_paid: 0,
        amount_refunded: 0,
        incident_mode: false,
        expires_at: afterHours(-10),
        released_at: afterHours(-24),
        finished_at: afterHours(-24),
        created_at: afterHours(-25),
        events: [
            {
                event_id: "ev-1",
                event_type: "DONE",
                sheets: 1,
                detail: "In xong 1/1 tờ",
                occurred_at: afterHours(-24),
            },
        ],
    },
    {
        id: "job-004",
        code: "P-23E04",
        status: "PARTIAL",
        status_reason: "JAM",
        campus_id: mockCampuses[0].id,
        printer_id: "prn-cs1-t3-05",
        printer_name: "Tầng 3 - Máy 05",
        file_id: "file-001",
        original_name: "DeCuong_LTM.pdf",
        copies: 1,
        paper_size: "A4",
        color: "BW",
        duplex: true,
        page_range: "1-16",
        sheets_planned: 8,
        sheets_printed: 5,
        free_sheets_held: 0,
        free_sheets_used: 0,
        unit_price: 750,
        amount_held: 6000,
        amount_captured: 3750,
        payment_mode: "PER_JOB",
        amount_paid: 6000,
        amount_refunded: 2250,
        incident_mode: false,
        expires_at: afterHours(-20),
        released_at: afterHours(-36),
        finished_at: afterHours(-36),
        created_at: afterHours(-37),
        payment_ref: "pay_23e04",
        events: [
            {
                event_id: "ev-2",
                event_type: "JAM",
                sheets: 5,
                detail: "Kẹt giấy sau khi in 5/8 tờ, hoàn 2.250đ",
                occurred_at: afterHours(-36),
            },
        ],
    },
];

// luu tam quote va idempotency key trong mock
const savedQuotes: Record<
    string,
    { quote: PrintQuote; payload: PrintQuotePayload; used: boolean }
> = {};
const savedIdem: Record<string, unknown> = {};

// ham dem trang don gian theo chuoi "1-3, 5"
export function countPageRange(
    rangeText: string | null | undefined,
    totalPages: number
): number {
    if (!rangeText || !rangeText.trim()) return totalPages;
    const set = new Set<number>();
    const parts = rangeText.split(",");
    for (let i = 0; i < parts.length; i++) {
        const p = parts[i].trim();
        if (!p) continue;
        if (p.includes("-")) {
            const arr = p.split("-");
            if (arr.length !== 2) throw new Error("Khoảng trang không hợp lệ");
            const a = Number(arr[0].trim());
            const b = Number(arr[1].trim());
            if (
                !Number.isInteger(a) ||
                !Number.isInteger(b) ||
                a < 1 ||
                b < a ||
                b > totalPages
            ) {
                throw new Error(
                    `Khoảng trang phải nằm từ 1 đến ${totalPages}`
                );
            }
            for (let x = a; x <= b; x++) set.add(x);
        } else {
            const n = Number(p);
            if (!Number.isInteger(n) || n < 1 || n > totalPages) {
                throw new Error(`Trang ${p} vượt quá ${totalPages} trang`);
            }
            set.add(n);
        }
    }
    if (set.size === 0) throw new Error("Khoảng trang không hợp lệ");
    return set.size;
}

export function buildMockMergedFile(
    files: LocalPickFile[],
    originalName?: string
): PrintFile {
    const totalSize = files.reduce((sum, f) => sum + f.size, 0);
    const name = originalName?.trim()
        ? originalName.trim().toLowerCase().endsWith(".pdf")
            ? originalName.trim()
            : `${originalName.trim()}.pdf`
        : `Anh_gop_${files.length}_trang.pdf`;

    const item: PrintFile = {
        id: "file-merge-" + Date.now(),
        original_name: name,
        content_type: "application/pdf",
        size_bytes: totalSize,
        source: "CAMERA",
        status: "READY",
        page_count: files.length,
        scan_status: "CLEAN",
        reject_reason: null,
        delete_after: afterHours(24),
    };
    mockFilesList.unshift(item);
    return item;
}

export function buildMockDriveFile(
    driveFileId: string,
    originalName?: string | null
): PrintFile {
    const item: PrintFile = {
        id: "file-drive-" + Date.now(),
        original_name: originalName?.trim() || `Drive_${driveFileId.slice(0, 8)}.pdf`,
        content_type: "application/pdf",
        size_bytes: 1600000,
        source: "GOOGLE_DRIVE",
        status: "READY",
        page_count: 6,
        scan_status: "CLEAN",
        reject_reason: null,
        delete_after: afterHours(24),
    };
    mockFilesList.unshift(item);
    return item;
}

export function buildMockQuote(payload: PrintQuotePayload): PrintQuote {
    const file = mockFilesList.find((f) => f.id === payload.file_id);
    if (!file || file.status !== "READY" || !file.page_count) {
        throw makeMockError("FILE_NOT_READY", "File chưa sẵn sàng để báo giá");
    }

    const pagesSelected = countPageRange(payload.page_range, file.page_count);
    const sheets =
        Math.ceil(pagesSelected / (payload.duplex ? 2 : 1)) * payload.copies;

    let unitPrice = payload.color === "COLOR" ? 2000 : 500;
    if (payload.paper_size === "A3") unitPrice = unitPrice * 2;
    if (payload.duplex) unitPrice = Math.round(unitPrice * 1.5);

    const incident = getMockActiveIncident(payload.campus_id);
    let freeSheets = 0;
    let paidSheets = sheets;
    let total = 0;

    if (incident) {
        if (sheets > incident.per_user_sheet_limit) {
            throw makeMockError(
                "INCIDENT_LIMIT_EXCEEDED",
                `Chế độ sự cố chỉ cho in tối đa ${incident.per_user_sheet_limit} tờ`
            );
        }
        paidSheets = 0;
        total = 0;
    } else {
        freeSheets = mockFreeQuota.eligible
            ? Math.min(sheets, mockFreeQuota.remaining)
            : 0;
        paidSheets = sheets - freeSheets;
        total = paidSheets * unitPrice;
    }

    const quote: PrintQuote = {
        quote_id: "q-" + Date.now() + "-" + Math.floor(Math.random() * 1000),
        pages_selected: pagesSelected,
        sheets,
        free_sheets: freeSheets,
        paid_sheets: paidSheets,
        unit_price: unitPrice,
        total,
        incident_mode: incident !== null,
        free_quota: incident
            ? null
            : {
                  year_month: mockFreeQuota.year_month,
                  granted: mockFreeQuota.granted,
                  remaining: mockFreeQuota.remaining,
              },
        expires_at: afterMinutes(15),
    };

    savedQuotes[quote.quote_id] = { quote, payload, used: false };
    return quote;
}

export function expireMockQuote(quoteId: string) {
    if (savedQuotes[quoteId]) {
        savedQuotes[quoteId].quote.expires_at = new Date(
            Date.now() - 5000
        ).toISOString();
    }
}

export function buildMockJob(quoteId: string, idemKey: string): PrintJob {
    if (!idemKey) {
        throw new Error("Thiếu Idempotency-Key");
    }
    const cacheKey = "create:" + idemKey;
    if (savedIdem[cacheKey]) {
        return savedIdem[cacheKey] as PrintJob;
    }

    const found = savedQuotes[quoteId];
    if (!found) throw makeMockError("QUOTE_STALE", "Không tìm thấy báo giá");
    if (found.used) {
        throw makeMockError(
            "QUOTE_USED",
            "Báo giá đã dùng rồi, vui lòng lấy báo giá mới"
        );
    }
    if (new Date(found.quote.expires_at).getTime() < Date.now()) {
        throw makeMockError(
            "QUOTE_EXPIRED",
            "Báo giá đã hết hạn 15 phút, vui lòng lấy báo giá mới"
        );
    }

    const incidentNow = getMockActiveIncident(found.payload.campus_id);
    if (Boolean(incidentNow) !== found.quote.incident_mode) {
        throw makeMockError(
            "QUOTE_STALE",
            "Chế độ sự cố đã thay đổi, vui lòng xem giá lại"
        );
    }

    if (
        !found.quote.incident_mode &&
        found.quote.free_sheets > mockFreeQuota.remaining
    ) {
        throw makeMockError(
            "QUOTE_STALE",
            "Số tờ miễn phí đã thay đổi, vui lòng xem giá lại"
        );
    }

    const file = mockFilesList.find((f) => f.id === found.payload.file_id);
    found.used = true;

    if (!found.quote.incident_mode && found.quote.free_sheets > 0) {
        mockFreeQuota = {
            ...mockFreeQuota,
            held: mockFreeQuota.held + found.quote.free_sheets,
            remaining: Math.max(
                0,
                mockFreeQuota.remaining - found.quote.free_sheets
            ),
        };
    }

    const isFree = found.quote.total === 0;
    const code = "P-" + Math.random().toString(36).substring(2, 7).toUpperCase();
    const payRef = isFree ? null : "pay_" + code.toLowerCase();

    const newJob: PrintJob = {
        id: "job-" + Date.now(),
        code,
        status: isFree ? "HELD" : "AWAITING_PAYMENT",
        status_reason: null,
        campus_id: found.payload.campus_id,
        printer_id: null,
        printer_name: null,
        file_id: found.payload.file_id,
        original_name: file?.original_name ?? "TaiLieu.pdf",
        copies: found.payload.copies,
        paper_size: found.payload.paper_size,
        color: found.payload.color,
        duplex: found.payload.duplex,
        page_range: found.payload.page_range ?? null,
        sheets_planned: found.quote.sheets,
        sheets_printed: 0,
        free_sheets_held: found.quote.free_sheets,
        free_sheets_used: 0,
        unit_price: found.quote.unit_price,
        amount_held: found.quote.total,
        amount_captured: 0,
        payment_mode: "PER_JOB",
        amount_paid: 0,
        amount_refunded: 0,
        incident_mode: found.quote.incident_mode,
        expires_at: isFree ? afterHours(24) : afterMinutes(15),
        released_at: null,
        finished_at: null,
        created_at: new Date().toISOString(),
        payment_ref: payRef,
        payment: isFree
            ? null
            : {
                  payment_ref: payRef!,
                  pay_url: `https://test-payment.momo.vn/pay/${payRef}`,
                  qr_content: `000201010212SMARTLIB${found.quote.total}${code}`,
                  expires_at: afterMinutes(15),
              },
        events: [],
    };

    mockJobsList.unshift(newJob);
    savedIdem[cacheKey] = newJob;
    return newJob;
}

export function mockPayJobSuccess(jobId: string) {
    const job = mockJobsList.find((j) => j.id === jobId);
    if (!job || job.status !== "AWAITING_PAYMENT") return;
    job.status = "HELD";
    job.amount_paid = job.amount_held;
    job.expires_at = afterHours(24);
}

export function mockCancelJobById(jobId: string): PrintJob {
    const job = mockJobsList.find((j) => j.id === jobId);
    if (!job) throw new Error("Không tìm thấy lệnh in");
    if (
        job.status !== "AWAITING_PAYMENT" &&
        job.status !== "HELD" &&
        job.status !== "HOLD_FAILED"
    ) {
        throw makeMockError(
            "JOB_NOT_CANCELLABLE",
            "Lệnh đã nhả hoặc đã kết thúc, không hủy được"
        );
    }
    if (job.free_sheets_held > 0) {
        mockFreeQuota = {
            ...mockFreeQuota,
            held: Math.max(0, mockFreeQuota.held - job.free_sheets_held),
            remaining: Math.min(
                mockFreeQuota.granted,
                mockFreeQuota.remaining + job.free_sheets_held
            ),
        };
    }
    job.status = "CANCELLED";
    job.status_reason = "USER_CANCELLED";
    job.amount_refunded = job.amount_paid;
    job.finished_at = new Date().toISOString();
    return { ...job };
}

export function mockReleaseByQr(
    payload: ReleaseJobsPayload,
    idemKey: string
): ReleaseJobsResponse {
    if (!idemKey) throw new Error("Thiếu Idempotency-Key");
    const cacheKey = "release:" + idemKey;
    if (savedIdem[cacheKey]) {
        return savedIdem[cacheKey] as ReleaseJobsResponse;
    }

    const qr = payload.printer_qr.trim();
    if (!qr.startsWith("SLP1.")) {
        throw makeMockError(
            "PRINTER_QR_INVALID",
            "Mã QR không đúng định dạng máy in thư viện (phải bắt đầu bằng SLP1.)"
        );
    }
    if (!mockWifiOk) {
        throw makeMockError(
            "OUTSIDE_LIBRARY_NETWORK",
            "Bạn chưa kết nối Wi-Fi thư viện Cơ sở 1"
        );
    }

    let printer = {
        id: "prn-cs1-t1-01",
        name: "Tầng 1 - Máy 01",
        supportsColor: true,
        supportsA3: true,
        ready: true,
    };

    if (qr === "SLP1.CS1-T2-02") {
        printer = {
            id: "prn-cs1-t2-02",
            name: "Tầng 2 - Máy 02 (Chỉ trắng đen A4)",
            supportsColor: false,
            supportsA3: false,
            ready: true,
        };
    } else if (qr === "SLP1.CS1-T3-05") {
        printer = {
            id: "prn-cs1-t3-05",
            name: "Tầng 3 - Máy 05",
            supportsColor: true,
            supportsA3: false,
            ready: false,
        };
    } else if (qr !== "SLP1.CS1-T1-01") {
        throw makeMockError(
            "PRINTER_NOT_FOUND",
            "Không tìm thấy máy in ứng với mã QR này"
        );
    }

    if (!printer.ready) {
        throw makeMockError(
            "PRINTER_UNAVAILABLE",
            "Máy in đang lỗi, vui lòng chọn máy khác"
        );
    }

    const targets = mockJobsList.filter(
        (j) =>
            j.status === "HELD" &&
            (!payload.job_ids ||
                payload.job_ids.length === 0 ||
                payload.job_ids.includes(j.id))
    );

    if (targets.length === 0) {
        throw makeMockError(
            "NO_JOB_TO_RELEASE",
            "Không có lệnh nào ở trạng thái sẵn sàng in tại cơ sở này"
        );
    }

    const released: ReleaseJobsResponse["released"] = [];
    const skipped: ReleaseJobsResponse["skipped"] = [];

    for (const j of targets) {
        if (j.color === "COLOR" && !printer.supportsColor) {
            skipped.push({ id: j.id, code: j.code, reason: "PRINTER_NO_COLOR" });
            continue;
        }
        if (j.paper_size === "A3" && !printer.supportsA3) {
            skipped.push({ id: j.id, code: j.code, reason: "PRINTER_NO_A3" });
            continue;
        }
        j.status = "COMPLETED";
        j.printer_id = printer.id;
        j.printer_name = printer.name;
        j.sheets_printed = j.sheets_planned;
        j.free_sheets_used = j.free_sheets_held;
        if (j.free_sheets_held > 0) {
            const nextHeld = Math.max(0, mockFreeQuota.held - j.free_sheets_held);
            const nextUsed = Math.min(
                mockFreeQuota.granted,
                mockFreeQuota.used + j.free_sheets_held
            );
            mockFreeQuota = {
                ...mockFreeQuota,
                held: nextHeld,
                used: nextUsed,
                remaining: Math.max(
                    0,
                    mockFreeQuota.granted - nextUsed - nextHeld
                ),
            };
        }
        j.amount_captured = j.amount_held;
        j.released_at = new Date().toISOString();
        j.finished_at = new Date().toISOString();
        j.events = [
            ...(j.events ?? []),
            {
                event_id: "ev-" + Date.now(),
                event_type: "DONE",
                sheets: j.sheets_planned,
                detail: `Đã in xong tại ${printer.name}`,
                occurred_at: new Date().toISOString(),
            },
        ];
        released.push({ id: j.id, code: j.code, sheets: j.sheets_planned });
    }

    if (released.length === 0) {
        throw makeMockError(
            "NOTHING_RELEASED",
            "Không nhả được lệnh nào (máy in không hỗ trợ màu hoặc khổ A3 của lệnh này)"
        );
    }

    const res: ReleaseJobsResponse = {
        printer: { id: printer.id, name: printer.name },
        released,
        skipped,
    };
    savedIdem[cacheKey] = res;
    return res;
}
