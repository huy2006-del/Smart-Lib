import type {
    AuthRole,
    ConsentAcceptResponse,
    ConsentWithdrawResponse,
    CreateDataRequestPayload,
    DataExportResponse,
    DataRequestItem,
    MockLoginScenario,
    QrTokenResponse,
    SessionResponse,
    UserProfile,
} from "../types/auth";

export const MOCK_CONSENT_VERSION = "v1.0";
export const MOCK_QR_TTL_SECONDS = 30;
const MOCK_CAMPUS_ID = "c1000000-0000-4000-8000-000000000001";

type MockDbState = {
    activeRole: AuthRole;
    consentAccepted: boolean;
    consentAcceptedAt: string | null;
    consentWithdrawnAt: string | null;
    qrNonceCounter: number;
    dataRequests: DataRequestItem[];
};

const initialDate = "2026-09-01T08:00:00Z";

function createInitialRequests(): DataRequestItem[] {
    return [
        {
            id: "req-mock-001",
            kind: "DELETE",
            status: "REJECTED",
            reason: "Muốn ẩn danh hóa tài khoản thử nghiệm",
            note: "Bạn còn 1 sách đang mượn chưa trả, vui lòng hoàn tất trước khi gửi lại.",
            created_at: "2026-12-10T09:15:00Z",
            processed_at: "2026-12-11T14:20:00Z",
        },
        {
            id: "req-mock-002",
            kind: "CORRECT",
            status: "PENDING",
            reason: "Cập nhật họ tên có dấu theo thẻ sinh viên mới",
            note: null,
            created_at: "2026-12-22T03:30:00Z",
            processed_at: null,
        },
    ];
}

const mockState: MockDbState = {
    activeRole: "student",
    consentAccepted: true,
    consentAcceptedAt: "2026-12-01T02:00:00Z",
    consentWithdrawnAt: null,
    qrNonceCounter: 1,
    dataRequests: createInitialRequests(),
};

function makeNonce(counter: number): string {
    const rand = Math.random().toString(36).slice(2, 10);
    return `${counter}-${Date.now().toString(36)}-${rand}`;
}

function buildMockUser(role: AuthRole) {
    if (role === "lecturer") {
        return {
            id: "u2000000-0000-4000-8000-000000000002",
            student_code: "GV-0042",
            email: "giangvien.demo@smartlib.edu.vn",
            full_name: "ThS. Trần Hoàng Nam",
            user_group: "LECTURER",
            status: "ACTIVE",
            home_campus_id: MOCK_CAMPUS_ID,
            created_at: initialDate,
            last_synced_at: new Date().toISOString(),
            google_subject: "mock-google-sub-lecturer",
            inactive_since: null,
            anonymized_at: null,
        };
    }

    return {
        id: "u1000000-0000-4000-8000-000000000001",
        student_code: "2251010099",
        email: "dat.nguyen@ut.edu.vn",
        full_name: "Nguyễn Thành Đạt",
        user_group: "STUDENT",
        status: "ACTIVE",
        home_campus_id: MOCK_CAMPUS_ID,
        created_at: initialDate,
        last_synced_at: new Date().toISOString(),
        google_subject: "mock-google-sub-student",
        inactive_since: null,
        anonymized_at: null,
    };
}

export function setMockRole(role: AuthRole) {
    mockState.activeRole = role;
}

export function getMockScenarioError(scenario: MockLoginScenario): string | null {
    switch (scenario) {
        case "CANCELLED":
            return "Bạn đã hủy đăng nhập Google.";
        case "DOMAIN_NOT_ALLOWED":
            return "Email không thuộc tên miền trường được phép (@ut.edu.vn / @smartlib.edu.vn).";
        case "ACCOUNT_LOCKED":
            return "Tài khoản của bạn đang bị khóa. Vui lòng liên hệ thủ thư để được hỗ trợ.";
        case "SESSION_EXPIRED":
            return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
        default:
            return null;
    }
}

export function buildMockSession(role: AuthRole): SessionResponse {
    mockState.activeRole = role;
    const user = buildMockUser(role);
    const consentRequired = !mockState.consentAccepted;

    return {
        user,
        role: role === "lecturer" ? "LECTURER" : null,
        can_borrow: mockState.consentAccepted,
        can_print: mockState.consentAccepted,
        consent_required: consentRequired,
        consent_version: MOCK_CONSENT_VERSION,
        access_token: `mock-access-${role}`,
        refresh_token: `mock-refresh-${role}`,
        expires_in: 900,
        mfa_required: false,
        mfa_enrolled: role === "lecturer" ? true : null,
    };
}

export function buildMockProfile(role?: AuthRole): UserProfile {
    const resolvedRole = role ?? mockState.activeRole;
    const user = buildMockUser(resolvedRole);
    const consentRequired = !mockState.consentAccepted;
    const blockReasons: string[] = [];

    if (consentRequired) {
        blockReasons.push("CONSENT_REQUIRED");
    }

    return {
        user,
        role: resolvedRole === "lecturer" ? "LECTURER" : null,
        campus_ids: [MOCK_CAMPUS_ID],
        can_borrow: !consentRequired,
        can_print: !consentRequired,
        consent_required: consentRequired,
        consent_version: MOCK_CONSENT_VERSION,
        borrow_block_reasons: blockReasons,
        cards: [
            {
                id: "card-mock-01",
                card_type: "BARCODE",
                card_value: resolvedRole === "lecturer" ? "GV004288" : "SV2251010099",
                active: true,
            },
            {
                id: "card-mock-02",
                card_type: "NFC",
                card_value: resolvedRole === "lecturer" ? "04:B2:18:C9" : "04:A1:77:F2",
                active: true,
            },
        ],
    };
}

export function mockAcceptConsent(version: string): ConsentAcceptResponse {
    if (version !== MOCK_CONSENT_VERSION) {
        throw new Error(
            `Phiên bản đồng ý không khớp. Phiên bản hiện hành là ${MOCK_CONSENT_VERSION}.`
        );
    }

    mockState.consentAccepted = true;
    mockState.consentAcceptedAt = new Date().toISOString();
    mockState.consentWithdrawnAt = null;

    return {
        accepted: true,
        consent_version: version,
    };
}

export function mockWithdrawConsent(): ConsentWithdrawResponse {
    if (!mockState.consentAccepted) {
        throw new Error("Bạn chưa đồng ý hoặc đã rút đồng ý trước đó.");
    }

    mockState.consentAccepted = false;
    mockState.consentWithdrawnAt = new Date().toISOString();
    mockState.dataRequests.unshift({
        id: `req-mock-${Date.now()}`,
        kind: "WITHDRAW_CONSENT",
        status: "DONE",
        reason: "Người dùng chủ động rút đồng ý thu thập dữ liệu",
        note: "Đã khóa mượn và in mới; vẫn cho phép trả sách và thanh toán phạt.",
        created_at: mockState.consentWithdrawnAt,
        processed_at: mockState.consentWithdrawnAt,
    });

    return {
        withdrawn: true,
        can_borrow: false,
        can_print: false,
    };
}

export function mockCreateQrToken(): QrTokenResponse {
    const nonce = makeNonce(mockState.qrNonceCounter++);
    const expiresAt = new Date(
        Date.now() + MOCK_QR_TTL_SECONDS * 1000
    ).toISOString();

    return {
        qr_payload: `SLQR1.${nonce}`,
        expires_at: expiresAt,
        ttl_seconds: MOCK_QR_TTL_SECONDS,
    };
}

export function mockGetDataRequests(): DataRequestItem[] {
    return mockState.dataRequests.map((item) => ({ ...item }));
}

export function mockCreateDataRequest(
    payload: CreateDataRequestPayload
): DataRequestItem {
    const hasPending = mockState.dataRequests.some(
        (item) => item.kind === payload.kind && item.status === "PENDING"
    );

    if (hasPending) {
        throw new Error(
            "Bạn đã có một yêu cầu cùng loại đang chờ quản trị viên xử lý."
        );
    }

    const created: DataRequestItem = {
        id: `req-mock-${Date.now()}`,
        kind: payload.kind,
        status: "PENDING",
        reason: payload.reason?.trim() || null,
        note: null,
        created_at: new Date().toISOString(),
        processed_at: null,
    };

    mockState.dataRequests.unshift(created);
    return { ...created };
}

export function mockBuildDataExport(role?: AuthRole): DataExportResponse {
    const resolvedRole = role ?? mockState.activeRole;
    const user = buildMockUser(resolvedRole);
    const now = new Date().toISOString();

    mockState.dataRequests.unshift({
        id: `req-mock-export-${Date.now()}`,
        kind: "EXPORT",
        status: "DONE",
        reason: "Xuất bản sao dữ liệu cá nhân (UC-22)",
        note: null,
        created_at: now,
        processed_at: now,
    });

    return {
        generated_at: now,
        profile: {
            id: user.id,
            student_code: user.student_code,
            email: user.email,
            full_name: user.full_name,
            user_group: user.user_group,
            status: user.status,
            home_campus_id: user.home_campus_id,
            created_at: user.created_at,
            last_synced_at: user.last_synced_at,
        },
        cards: [
            {
                card_type: "BARCODE",
                card_value: resolvedRole === "lecturer" ? "GV004288" : "SV2251010099",
                active: true,
                created_at: initialDate,
            },
        ],
        consents: mockState.consentAcceptedAt
            ? [
                  {
                      consent_version: MOCK_CONSENT_VERSION,
                      accepted_at: mockState.consentAcceptedAt,
                      withdrawn_at: mockState.consentWithdrawnAt,
                  },
              ]
            : [],
        loans: [
            {
                borrowed_at: "2026-12-15T03:00:00Z",
                due_date: "2026-12-29",
                returned_at: null,
                renew_count: 0,
                channel: "SELF_SERVICE",
                title: "Clean Code",
                barcode: "SL-BK-00192",
            },
        ],
        reservations: [],
        fines: [],
        print_jobs: [
            {
                code: "IN-2026-0142",
                status: "COMPLETED",
                sheets_planned: 10,
                sheets_printed: 10,
                amount_captured: 0,
                amount_refunded: 0,
                created_at: "2026-12-18T07:10:00Z",
            },
        ],
        print_files: [],
        free_quotas: [
            {
                year_month: "2026-12",
                granted: 50,
                used: 10,
                held: 0,
            },
        ],
        print_refunds: [],
        notifications: [
            {
                kind: "LOAN_DUE_SOON",
                ref_id: "loan-mock-01",
                sent_at: "2026-12-26T00:00:00Z",
            },
        ],
        data_requests: mockState.dataRequests.map((item) => ({
            kind: item.kind,
            status: item.status,
            created_at: item.created_at,
            processed_at: item.processed_at,
        })),
        retention: {
            loanHistoryMonths: 36,
            printJobMonths: 24,
            inactiveAccountMonths: 24,
            notificationDays: 90,
        },
    };
}

export function resetMockAuthState() {
    mockState.consentAccepted = true;
    mockState.consentAcceptedAt = "2026-12-01T02:00:00Z";
    mockState.consentWithdrawnAt = null;
    mockState.qrNonceCounter = 1;
    mockState.dataRequests = createInitialRequests();
}
