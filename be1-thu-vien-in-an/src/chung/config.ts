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
      freeSheetsGroups: list('FREE_SHEETS_GROUPS', ['STUDENT']),
      freeSheetsOnlyA4Bw: bool('FREE_SHEETS_ONLY_A4_BW', true),
      incidentDefaultHours: int('INCIDENT_DEFAULT_HOURS', 4),
      incidentDefaultSheetLimit: int('INCIDENT_DEFAULT_SHEET_LIMIT', 20),
      reservationHoldDays: int('RESERVATION_HOLD_DAYS', 3),
      blockBorrowOnUnpaidFines: bool('BLOCK_BORROW_ON_UNPAID_FINES', false),
    },
    schedulerEnabled: bool('SCHEDULER_ENABLED', true),
  };
}

export type AppConfig = ReturnType<typeof loadConfig>;
export const APP_CONFIG = Symbol('APP_CONFIG');
