import 'dotenv/config';

function str(name: string, def = ''): string {
  return process.env[name] ?? def;
}
function int(name: string, def: number): number {
  const v = process.env[name];
  return v === undefined || v === '' ? def : parseInt(v, 10);
}
function bool(name: string, def: boolean): boolean {
  const v = process.env[name];
  return v === undefined || v === '' ? def : ['1', 'true', 'yes'].includes(v.toLowerCase());
}
function list(name: string, def: string[] = []): string[] {
  const v = process.env[name];
  return v ? v.split(',').map((s) => s.trim()).filter(Boolean) : def;
}

/** Cấu hình đọc từ biến môi trường. Xem .env.example để biết ý nghĩa từng biến. */
export function loadConfig() {
  return {
    env: str('NODE_ENV', 'development'),
    port: int('PORT', 3001),
    databaseUrl: str('DATABASE_URL', 'postgres://smartlib:smartlib@localhost:5432/smartlib_be1'),
    auth: {
      jwtSecret: str('JWT_SECRET', 'dev-secret'),
      accessTtl: str('ACCESS_TOKEN_TTL', '15m'),
      refreshTtl: str('REFRESH_TOKEN_TTL', '30d'),
      googleClientIds: list('GOOGLE_CLIENT_IDS'),
      googleAllowedDomain: str('GOOGLE_ALLOWED_DOMAIN'),
      directorySaJson: str('GOOGLE_DIRECTORY_SA_JSON'),
      directoryAdminEmail: str('GOOGLE_DIRECTORY_ADMIN_EMAIL'),
      devLogin: bool('AUTH_DEV_LOGIN', false),
      qrTtlSeconds: int('QR_TOKEN_TTL_SECONDS', 30),
      consentVersion: str('CONSENT_VERSION', '2026-09'),
      /** Bắt buộc xác thực hai lớp (TOTP) cho mọi nhân sự: thủ thư, kế toán, quản trị, kỹ thuật */
      staffMfaRequired: bool('STAFF_MFA_REQUIRED', true),
      /** Khóa mã hóa bí mật TOTP (32 byte, hex hoặc base64). Trống thì suy ra từ JWT_SECRET (chỉ dev) */
      mfaEncKey: str('MFA_ENC_KEY'),
      mfaIssuer: str('MFA_ISSUER', 'Smart-Lib'),
      /** Phiên nhân sự ngắn hơn bạn đọc */
      staffRefreshTtl: str('STAFF_REFRESH_TOKEN_TTL', '12h'),
    },
    /** PER_JOB: thu tiền theo từng lệnh in qua MoMo/QR (mặc định khi chưa có giấy phép ví). WALLET: ví nội bộ giữ/trừ tiền */
    payment: {
      mode: str('PAYMENT_MODE', 'PER_JOB') as 'PER_JOB' | 'WALLET',
      /** Thời gian chờ thanh toán một lệnh in (phút) */
      payTimeoutMinutes: int('PRINT_PAYMENT_TIMEOUT_MINUTES', 15),
    },
    /** Tích hợp phần mềm thư viện hiện có của trường. NONE: BE 1 tự quản danh mục và mượn trả */
    ils: {
      mode: str('ILS_MODE', 'NONE') as 'NONE' | 'SIP2' | 'REST' | 'CUSTOM',
      sip2: {
        host: str('SIP2_HOST'),
        port: int('SIP2_PORT', 6001),
        user: str('SIP2_USER'),
        password: str('SIP2_PASSWORD'),
        location: str('SIP2_LOCATION'),
        institution: str('SIP2_INSTITUTION'),
        timeoutMs: int('SIP2_TIMEOUT_MS', 5000),
        /** Mã bạn đọc gửi sang phần mềm thư viện: student_code hoặc mã thẻ đầu tiên */
        patronIdField: str('SIP2_PATRON_ID_FIELD', 'student_code') as 'student_code' | 'card',
        encoding: str('SIP2_ENCODING', 'utf8') as 'utf8' | 'latin1',
      },
      rest: { baseUrl: str('ILS_REST_BASE_URL'), token: str('ILS_REST_TOKEN') },
      /** ILS_MODE=CUSTOM: phần mềm thư viện riêng của trường, hau tự viết adapter (phan-mem-rieng.adapter.ts) */
      custom: { baseUrl: str('ILS_CUSTOM_BASE_URL'), token: str('ILS_CUSTOM_TOKEN') },
    },
    be2: {
      mode: str('BE2_MODE', 'fake') as 'fake' | 'http',
      baseUrl: str('BE2_BASE_URL', 'http://localhost:3002'),
    },
    serviceToken: str('SERVICE_TOKEN', 'dev-service-token'),
    storage: {
      mode: str('STORAGE_MODE', 'memory') as 'memory' | 's3',
      endpoint: str('S3_ENDPOINT'),
      region: str('S3_REGION', 'vn-hcm-1'),
      bucket: str('S3_BUCKET', 'smartlib-print'),
      accessKey: str('S3_ACCESS_KEY'),
      secretKey: str('S3_SECRET_KEY'),
    },
    fileProcessing: {
      clamavHost: str('CLAMAV_HOST'),
      clamavPort: int('CLAMAV_PORT', 3310),
      sofficeBin: str('SOFFICE_BIN'),
      maxUploadMb: int('MAX_UPLOAD_MB', 50),
    },
    rules: {
      printJobHoldHours: int('PRINT_JOB_HOLD_HOURS', 24),
      printQuoteTtlMinutes: int('PRINT_QUOTE_TTL_MINUTES', 15),
      freeSheetsPerMonth: int('FREE_SHEETS_PER_MONTH', 3),
      freeSheetsGroups: list('FREE_SHEETS_GROUPS', ['STUDENT', 'LECTURER', 'STAFF']),
      freeSheetsOnlyA4Bw: bool('FREE_SHEETS_ONLY_A4_BW', false),
      incidentDefaultHours: int('INCIDENT_DEFAULT_HOURS', 4),
      incidentDefaultSheetLimit: int('INCIDENT_DEFAULT_SHEET_LIMIT', 20),
      reservationHoldDays: int('RESERVATION_HOLD_DAYS', 3),
      blockBorrowOnUnpaidFines: bool('BLOCK_BORROW_ON_UNPAID_FINES', false),
      /** Hạn mức hoàn tiền theo bạn đọc trong 30 ngày; vượt thì cần quản trị duyệt */
      refundMaxCountPerReader30d: int('REFUND_MAX_COUNT_PER_READER_30D', 3),
      refundMaxAmountPerReader30d: int('REFUND_MAX_AMOUNT_PER_READER_30D', 100000),
    },
    /** Thời hạn lưu dữ liệu cá nhân (BRD 10.2, sửa đổi v1.1) */
    retention: {
      loanHistoryMonths: int('RETENTION_LOAN_HISTORY_MONTHS', 24),
      printJobMonths: int('RETENTION_PRINT_JOB_MONTHS', 12),
      inactiveAccountMonths: int('RETENTION_INACTIVE_ACCOUNT_MONTHS', 12),
      notificationDays: int('RETENTION_NOTIFICATION_DAYS', 90),
    },
    schedulerEnabled: bool('SCHEDULER_ENABLED', true),
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;
export const APP_CONFIG = Symbol('APP_CONFIG');
