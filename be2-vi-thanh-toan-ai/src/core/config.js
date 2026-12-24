import 'dotenv/config';
import { z } from 'zod';

const boolFromEnv = (defaultValue = false) =>
  z.preprocess((val) => {
    if (val === undefined || val === null || val === '') return defaultValue;
    if (typeof val === 'boolean') return val;
    const normalized = String(val).trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
    return val;
  }, z.boolean());

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default('http://localhost,http://localhost:5173'),
  TRUSTED_PROXIES: z.string().default('127.0.0.1/32,::1/128,172.16.0.0/12,10.0.0.0/8'),

  DATABASE_URL: z.string().min(1, 'Thiếu biến môi trường DATABASE_URL'),

  JWT_SECRET: z.string().min(16, 'JWT_SECRET phải dài tối thiểu 16 ký tự'),
  SERVICE_TOKEN: z.string().min(12, 'SERVICE_TOKEN phải dài tối thiểu 12 ký tự'),
  STAFF_MFA_REQUIRED: boolFromEnv(true),
  STAFF_REFRESH_TOKEN_TTL: z.coerce.number().int().min(1).max(12).default(12),
  BE1_BASE_URL: z.string().url().default('http://be1:8000'),
  BE1_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(5000),

  PAYMENT_MODE: z.enum(['PER_JOB', 'WALLET']).default('PER_JOB'),
  ANONYMIZED_USER_ID: z.string().uuid().default('00000000-0000-0000-0000-000000000000'),

  SCHEDULER_ENABLED: boolFromEnv(true),
  JOB06_CRON: z.string().default('0 3 * * *'),
  TZ: z.string().default('Asia/Ho_Chi_Minh'),
  RETENTION_AUDIT_MONTHS: z.coerce.number().int().min(24).default(24),
  RETENTION_AI_CHAT_MONTHS: z.coerce.number().int().min(1).default(12),
  RETENTION_TICKET_MONTHS: z.coerce.number().int().min(1).default(12),
  RETENTION_PAYMENT_USER_MONTHS: z.coerce.number().int().min(1).default(12),

  ALERT_REFUND_STAFF_24H_COUNT: z.coerce.number().int().min(1).default(5),
  ALERT_MFA_FAIL_1H_COUNT: z.coerce.number().int().min(1).default(5),
});

const WEAK_DEFAULTS = new Set([
  'doi-chuoi-bi-mat-jwt-dai-it-nhat-32-ky-tu',
  'doi-token-noi-bo-be2-goi-be1',
  'dev-secret-chi-dung-khi-dev-doi-khi-chay-that',
  'dev-service-token',
]);

export function loadConfig(env = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Cấu hình môi trường BE 2 không hợp lệ: ${details}`);
  }
  const data = parsed.data;

  if (data.NODE_ENV === 'production') {
    if (data.JWT_SECRET.length < 32 || WEAK_DEFAULTS.has(data.JWT_SECRET.trim())) {
      throw new Error('Ở production, JWT_SECRET phải khác mặc định và dài tối thiểu 32 ký tự');
    }
    if (data.SERVICE_TOKEN.length < 32 || WEAK_DEFAULTS.has(data.SERVICE_TOKEN.trim())) {
      throw new Error('Ở production, SERVICE_TOKEN phải khác mặc định và dài tối thiểu 32 ký tự');
    }
  }

  return Object.freeze({
    ...data,
    corsOriginsList: data.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    trustedProxiesList: data.TRUSTED_PROXIES.split(',').map((s) => s.trim()).filter(Boolean),
    isProduction: data.NODE_ENV === 'production',
    isTest: data.NODE_ENV === 'test',
  });
}

let cachedConfig = null;

export function getConfig() {
  if (!cachedConfig) {
    cachedConfig = loadConfig();
  }
  return cachedConfig;
}
