import axios from "axios";
import api from "../../../src/shared/api/client";
import { getApiErrorMessage } from "../../../src/shared/api/error";
import { env } from "../../../src/shared/config/env";
import {
    buildMockProfile,
    buildMockSession,
    mockAcceptConsent,
    mockBuildDataExport,
    mockCampuses,
    mockCreateDataRequest,
    mockCreateQrToken,
    mockGetDataRequests,
    mockWithdrawConsent,
} from "../mocks/auth.mock";
import type {
    ApiErrorPayload,
    AuthRole,
    AuthUserSummary,
    BackendPermissions,
    CampusSummary,
    ConsentAcceptResponse,
    ConsentWithdrawResponse,
    CreateDataRequestPayload,
    DataExportResponse,
    DataRequestItem,
    QrTokenResponse,
    SessionResponse,
    UserCard,
    UserProfile,
} from "../types/auth";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const BLOCK_REASON_LABELS: Record<string, string> = {
    CONSENT_REQUIRED: "Chưa đồng ý xử lý dữ liệu (hoặc đã rút đồng ý)",
    HAS_OVERDUE: "Còn sách quá hạn chưa trả",
    HAS_UNPAID_FINES: "Còn khoản phạt chưa thanh toán",
    ACCOUNT_LOCKED: "Tài khoản đang bị khóa",
    ACCOUNT_GRADUATED: "Tài khoản đã tốt nghiệp",
    ACCOUNT_INACTIVE: "Tài khoản không hoạt động",
    ACCOUNT_ANONYMIZED: "Tài khoản đã được ẩn danh hóa",
};

const ACCOUNT_STATUS_LABELS: Record<string, string> = {
    ACTIVE: "Đang hoạt động",
    LOCKED: "Đã khóa",
    GRADUATED: "Đã tốt nghiệp",
    INACTIVE: "Không hoạt động",
    ANONYMIZED: "Đã ẩn danh hóa",
};

const CARD_TYPE_LABELS: Record<string, string> = {
    MAGNETIC: "Thẻ từ",
    NFC: "NFC",
    BARCODE: "Mã vạch",
};

export function mapAccountStatusLabel(status: string): string {
    return ACCOUNT_STATUS_LABELS[status] ?? status;
}

export function mapBlockReasonLabel(code: string): string {
    return BLOCK_REASON_LABELS[code] ?? `Điều kiện chặn: ${code}`;
}

export function mapUserGroupLabel(userGroup?: string | null): string {
    const normalized = (userGroup ?? "").toUpperCase();
    if (normalized === "LECTURER") return "Giảng viên";
    if (normalized === "STAFF") return "Nhân sự";
    return "Sinh viên";
}

export function mapCodeFieldLabel(userGroup?: string | null): string {
    const normalized = (userGroup ?? "").toUpperCase();
    if (normalized === "LECTURER" || normalized === "STAFF") {
        return "Mã cán bộ";
    }
    return "Mã sinh viên";
}

export function formatLinkedCardSummary(cards?: UserCard[]): string {
    if (!cards || cards.length === 0) {
        return "Chưa liên kết";
    }
    const activeCard = cards.find((c) => c.active) ?? cards[0];
    const typeLabel =
        CARD_TYPE_LABELS[activeCard.card_type] ?? activeCard.card_type;
    const tail = activeCard.card_value.slice(-4);
    return `${typeLabel} ••${tail}`;
}

export function mapBackendRoleToAppRole(
    userGroup: string,
    role: string | null
): AuthRole {
    const normalizedGroup = userGroup.toUpperCase();
    const normalizedRole = role?.toUpperCase() ?? "";

    if (
        normalizedGroup === "LECTURER" ||
        normalizedGroup === "STAFF" ||
        normalizedRole === "LECTURER" ||
        normalizedRole === "LIBRARIAN" ||
        normalizedRole === "ADMIN" ||
        normalizedRole === "SUPPORT_L2" ||
        normalizedRole === "ACCOUNTANT"
    ) {
        return "lecturer";
    }

    return "student";
}

export function toAuthUserSummary(data: BackendPermissions): AuthUserSummary {
    const role = mapBackendRoleToAppRole(data.user.user_group, data.role);

    return {
        id: data.user.id,
        name: data.user.full_name,
        fullName: data.user.full_name,
        email: data.user.email,
        studentCode: data.user.student_code,
        role,
        backendRole: data.role,
        userGroup: data.user.user_group,
        status: data.user.status,
        homeCampusId: data.user.home_campus_id,
        canBorrow: data.can_borrow,
        canPrint: data.can_print,
        consentRequired: data.consent_required,
        consentVersion: data.consent_version,
    };
}

/**
 * Phân biệt lỗi mất mạng / timeout / 5xx với lỗi xác thực (401/403).
 */
export function isNetworkOrServerError(error: unknown): boolean {
    if (axios.isAxiosError(error)) {
        if (!error.response) {
            return true;
        }
        return error.response.status >= 500;
    }
    return false;
}

export function isAuthRejectedError(error: unknown): boolean {
    if (!axios.isAxiosError(error) || !error.response) {
        return false;
    }
    const status = error.response.status;
    if (status === 401) {
        return true;
    }
    if (status === 403) {
        const data = error.response.data as ApiErrorPayload | undefined;
        return (
            data?.code === "ACCOUNT_LOCKED" ||
            data?.code === "ACCOUNT_INACTIVE" ||
            data?.code === "ACCOUNT_ANONYMIZED" ||
            data?.code === "TOKEN_INVALID"
        );
    }
    return false;
}

export function getAuthErrorMessage(error: unknown): string {
    if (axios.isAxiosError(error)) {
        const data = error.response?.data as ApiErrorPayload | undefined;
        if (data?.message && typeof data.message === "string") {
            return data.message;
        }

        if (
            error.code === "ECONNABORTED" ||
            error.code === "ETIMEDOUT"
        ) {
            return "Kết nối quá thời gian chờ. Vui lòng kiểm tra mạng và thử lại.";
        }

        if (!error.response) {
            return "Không có kết nối mạng hoặc không thể tới máy chủ. Vui lòng kiểm tra Wi-Fi/4G.";
        }

        if (error.response.status === 403 && data?.code === "ACCOUNT_LOCKED") {
            return "Tài khoản đang bị khóa. Vui lòng liên hệ thủ thư.";
        }

        if (
            error.response.status === 403 &&
            data?.code === "ACCOUNT_ANONYMIZED"
        ) {
            return "Tài khoản đã được xóa/ẩn danh hóa theo yêu cầu.";
        }

        return getApiErrorMessage(error);
    }

    if (error instanceof Error && error.message) {
        return error.message;
    }

    return "Đã xảy ra lỗi không xác định, vui lòng thử lại.";
}

export async function loginWithGoogle(
    idToken: string
): Promise<SessionResponse> {
    if (!idToken.trim()) {
        throw new Error("Thiếu Google ID token.");
    }

    if (env.dataMode === "mock") {
        await sleep(300);
        return buildMockSession(
            idToken.includes("lecturer") ? "lecturer" : "student"
        );
    }

    const response = await api.post<SessionResponse>("/auth/google", {
        id_token: idToken,
    });
    return response.data;
}

/**
 * Đăng nhập thử qua POST /auth/dev-login (BE1 chỉ bật khi AUTH_DEV_LOGIN=true).
 */
export async function loginWithDevApi(
    email: string,
    fullName?: string
): Promise<SessionResponse> {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes("@")) {
        throw new Error("Vui lòng nhập email hợp lệ.");
    }

    if (env.dataMode === "mock") {
        await sleep(250);
        const isStaff =
            trimmedEmail.includes("thuthu") ||
            trimmedEmail.includes("quantri") ||
            trimmedEmail.includes("ketoan") ||
            trimmedEmail.includes("staff");
        const isLecturer =
            !isStaff &&
            (trimmedEmail.includes("gv") ||
                trimmedEmail.includes("lecturer"));

        const userGroup = isStaff
            ? "STAFF"
            : isLecturer
              ? "LECTURER"
              : "STUDENT";
        const role: AuthRole = isStaff || isLecturer ? "lecturer" : "student";

        return buildMockSession(role, {
            email: trimmedEmail,
            fullName: fullName?.trim() || undefined,
            userGroup,
        });
    }

    try {
        const response = await api.post<SessionResponse>("/auth/dev-login", {
            email: trimmedEmail,
            full_name: fullName?.trim() || null,
        });
        return response.data;
    } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 404) {
            throw new Error(
                "BE1 chưa bật endpoint /auth/dev-login trên môi trường này (AUTH_DEV_LOGIN=false)."
            );
        }
        throw error;
    }
}

export async function refreshAuthToken(
    refreshToken: string
): Promise<SessionResponse> {
    if (!refreshToken.trim()) {
        throw new Error("Không có refresh token.");
    }

    if (env.dataMode === "mock") {
        await sleep(200);
        const isLecturer =
            refreshToken.includes("lecturer") ||
            refreshToken.includes("staff");
        const userGroup = refreshToken.includes("staff")
            ? "STAFF"
            : isLecturer
              ? "LECTURER"
              : "STUDENT";
        return buildMockSession(isLecturer ? "lecturer" : "student", {
            userGroup,
        });
    }

    if (!env.apiBaseUrl) {
        throw new Error("Chưa cấu hình địa chỉ server Backend.");
    }

    const baseUrl = env.apiBaseUrl.replace(/\/+$/, "");

    // Gọi axios riêng để tránh vòng lặp qua interceptor của client dùng chung.
    const response = await axios.post<SessionResponse>(
        `${baseUrl}/auth/refresh`,
        { refresh_token: refreshToken },
        {
            timeout: 15000,
            headers: {
                Accept: "application/json",
            },
        }
    );

    return response.data;
}

export async function getMyProfile(
    roleHint?: AuthRole,
    signal?: AbortSignal
): Promise<UserProfile> {
    if (env.dataMode === "mock") {
        await sleep(180);
        return buildMockProfile(roleHint);
    }

    const response = await api.get<UserProfile>("/me", { signal });
    return response.data;
}

export async function getCampusesList(
    signal?: AbortSignal
): Promise<CampusSummary[]> {
    if (env.dataMode === "mock") {
        return mockCampuses;
    }

    const response = await api.get<CampusSummary[]>("/campuses", { signal });
    return response.data;
}

export async function acceptConsent(
    consentVersion: string
): Promise<ConsentAcceptResponse> {
    if (env.dataMode === "mock") {
        await sleep(220);
        return mockAcceptConsent(consentVersion);
    }

    const response = await api.post<ConsentAcceptResponse>("/me/consents", {
        consent_version: consentVersion,
    });
    return response.data;
}

export async function withdrawConsent(): Promise<ConsentWithdrawResponse> {
    if (env.dataMode === "mock") {
        await sleep(220);
        return mockWithdrawConsent();
    }

    const response = await api.post<ConsentWithdrawResponse>(
        "/me/consents/withdraw"
    );
    return response.data;
}

export async function createQrToken(): Promise<QrTokenResponse> {
    if (env.dataMode === "mock") {
        await sleep(160);
        return mockCreateQrToken();
    }

    const response = await api.post<QrTokenResponse>("/me/qr-token");
    return response.data;
}

export async function exportPersonalData(
    roleHint?: AuthRole,
    signal?: AbortSignal
): Promise<DataExportResponse> {
    if (env.dataMode === "mock") {
        await sleep(250);
        return mockBuildDataExport(roleHint);
    }

    const response = await api.get<DataExportResponse>("/me/data-export", {
        signal,
    });
    return response.data;
}

export async function getMyDataRequests(
    signal?: AbortSignal
): Promise<DataRequestItem[]> {
    if (env.dataMode === "mock") {
        await sleep(180);
        return mockGetDataRequests();
    }

    const response = await api.get<DataRequestItem[]>("/me/data-requests", {
        signal,
    });
    return response.data;
}

export async function createDataRequest(
    payload: CreateDataRequestPayload
): Promise<DataRequestItem> {
    if (env.dataMode === "mock") {
        await sleep(240);
        return mockCreateDataRequest(payload);
    }

    const response = await api.post<DataRequestItem>("/me/data-requests", {
        kind: "DELETE",
        reason: payload.reason?.trim() || undefined,
    });
    return response.data;
}
