import axios from "axios";
import api from "../../../src/shared/api/client";
import { getApiErrorMessage } from "../../../src/shared/api/error";
import { env } from "../../../src/shared/config/env";
import {
    buildMockProfile,
    buildMockSession,
    mockAcceptConsent,
    mockBuildDataExport,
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
    ConsentAcceptResponse,
    ConsentWithdrawResponse,
    CreateDataRequestPayload,
    DataExportResponse,
    DataRequestItem,
    QrTokenResponse,
    SessionResponse,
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
    ACTIVE: "Hoạt động",
    LOCKED: "Đã khóa",
    GRADUATED: "Đã tốt nghiệp",
    INACTIVE: "Không hoạt động",
    ANONYMIZED: "Đã ẩn danh hóa",
};

export function mapAccountStatusLabel(status: string): string {
    return ACCOUNT_STATUS_LABELS[status] ?? status;
}

export function mapBlockReasonLabel(code: string): string {
    return BLOCK_REASON_LABELS[code] ?? `Điều kiện chặn: ${code}`;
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
        normalizedRole === "ADMIN"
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
        canBorrow: data.can_borrow,
        canPrint: data.can_print,
        consentRequired: data.consent_required,
        consentVersion: data.consent_version,
    };
}

export function getAuthErrorMessage(error: unknown): string {
    if (axios.isAxiosError(error)) {
        const data = error.response?.data as ApiErrorPayload | undefined;
        if (data?.message && typeof data.message === "string") {
            return data.message;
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

export async function refreshAuthToken(
    refreshToken: string
): Promise<SessionResponse> {
    if (!refreshToken.trim()) {
        throw new Error("Không có refresh token.");
    }

    if (env.dataMode === "mock") {
        await sleep(200);
        return buildMockSession(
            refreshToken.includes("lecturer") ? "lecturer" : "student"
        );
    }

    if (!env.apiBaseUrl) {
        throw new Error("Chưa cấu hình địa chỉ server Backend.");
    }

    const baseUrl = env.apiBaseUrl.replace(/\/+$/, "");

    // Gọi axios riêng để không đi qua interceptor Bearer và tránh vòng lặp retry.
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

    if (payload.kind === "CORRECT") {
        throw new Error(
            "BE1 hiện chỉ hỗ trợ yêu cầu DELETE trên POST /me/data-requests. Yêu cầu CORRECT cần chốt lại với BE1 (xem ghi chú PR)."
        );
    }

    const response = await api.post<DataRequestItem>("/me/data-requests", {
        kind: payload.kind,
        reason: payload.reason?.trim() || undefined,
    });
    return response.data;
}
