import { z } from 'zod';
import { AppError } from '../../core/errors.js';

export const PRINTER_QR_REGEX = /^SLP1\.[A-Za-z0-9][A-Za-z0-9._-]{1,94}$/;
export const PRINTER_STATUSES = Object.freeze(['READY', 'OFFLINE', 'ERROR', 'MAINTENANCE']);
export const AGENT_STATUSES = Object.freeze(['ACTIVE', 'DISABLED']);
export const PRINTER_EVENT_TYPES = Object.freeze([
  'RELEASED',
  'PROGRESS',
  'JAM',
  'OUT_OF_TONER',
  'ERROR',
  'DONE',
]);

export function assertValidPrinterQr(qr) {
  const normalized = typeof qr === 'string' ? qr.trim() : '';
  if (!PRINTER_QR_REGEX.test(normalized)) {
    throw new AppError(
      422,
      'INVALID_PRINTER_QR',
      'Mã QR máy in không hợp lệ, bắt buộc theo định dạng SLP1.<mã_máy> (vd: SLP1.CS1-T1-01)'
    );
  }
  return normalized;
}

const normalizeQrObject = (val) => {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return {
      ...val,
      qrCode: val.qrCode ?? val.qr_code,
    };
  }
  return val;
};

const registerPrinterItemSchema = z.preprocess(
  normalizeQrObject,
  z.object({
    id: z.string().uuid().optional(),
    printerId: z.string().uuid().optional(),
    qrCode: z.string().trim().min(1, 'qrCode là bắt buộc').max(200),
    name: z.string().trim().min(1).max(200).nullable().optional(),
    model: z.string().trim().min(1).max(200).nullable().optional(),
    location: z.string().trim().min(1).max(200).nullable().optional(),
    status: z.enum(PRINTER_STATUSES).default('READY'),
    supportsColor: z.boolean().default(false),
    supportsA3: z.boolean().default(false),
  })
);

export const registerAgentSchema = z.object({
  agentId: z.string().uuid().optional(),
  campusId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(200).nullable().optional(),
  version: z.string().trim().min(1).max(100).default('1.0.0'),
  metadata: z.record(z.unknown()).nullable().optional(),
  printers: z.array(registerPrinterItemSchema).max(200).optional(),
});

const heartbeatPrinterItemSchema = z.preprocess(
  normalizeQrObject,
  z.object({
    id: z.string().uuid().optional(),
    printerId: z.string().uuid().optional(),
    qrCode: z.string().trim().min(1).max(200).optional(),
    status: z.enum(PRINTER_STATUSES),
    supportsColor: z.boolean().optional(),
    supportsA3: z.boolean().optional(),
    detail: z.string().trim().max(500).nullable().optional(),
  })
);

export const agentHeartbeatSchema = z.object({
  agentId: z.string().uuid().optional(),
  version: z.string().trim().min(1).max(100).optional(),
  online: z.boolean().optional(),
  metadata: z.record(z.unknown()).nullable().optional(),
  printers: z.array(heartbeatPrinterItemSchema).max(200).optional(),
});

export const agentIdParamSchema = z.object({
  id: z.string().uuid('agentId phải là UUID hợp lệ'),
});

export const listAgentsQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  status: z.enum(AGENT_STATUSES).optional(),
  online: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const createPrinterSchema = z.preprocess(
  normalizeQrObject,
  z.object({
    agentId: z.string().uuid('agentId phải là UUID hợp lệ'),
    qrCode: z.string().trim().min(1, 'qrCode là bắt buộc').max(200),
    name: z.string().trim().min(1).max(200).nullable().optional(),
    model: z.string().trim().min(1).max(200).nullable().optional(),
    location: z.string().trim().min(1).max(200).nullable().optional(),
    status: z.enum(PRINTER_STATUSES).default('READY'),
    supportsColor: z.boolean().default(false),
    supportsA3: z.boolean().default(false),
  })
);

export const listPrintersQuerySchema = z.object({
  campusId: z.string().uuid().optional(),
  agentId: z.string().uuid().optional(),
  status: z.enum(PRINTER_STATUSES).optional(),
  qrCode: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const printerIdParamSchema = z.object({
  id: z.string().uuid('printerId phải là UUID hợp lệ'),
});

export const dispatchPrinterIdParamSchema = z.object({
  printerId: z.string().uuid('printerId phải là UUID hợp lệ'),
});

export const printerQrParamSchema = z.object({
  qr: z.string().trim().min(1, 'Mã QR máy in là bắt buộc').max(200),
});

export const updatePrinterStatusSchema = z.object({
  status: z.enum(PRINTER_STATUSES),
  reason: z.string().trim().max(500).nullable().optional(),
});

export const updatePrinterQrSchema = z.preprocess(
  normalizeQrObject,
  z.object({
    qrCode: z.string().trim().min(1, 'qrCode là bắt buộc').max(200),
  })
);

const syncQrItemSchema = z.preprocess(
  normalizeQrObject,
  z.object({
    id: z.string().uuid().optional(),
    printerId: z.string().uuid().optional(),
    agentId: z.string().uuid().optional(),
    qrCode: z.string().trim().min(1, 'qrCode là bắt buộc').max(200),
    name: z.string().trim().min(1).max(200).nullable().optional(),
    model: z.string().trim().min(1).max(200).nullable().optional(),
    location: z.string().trim().min(1).max(200).nullable().optional(),
    status: z.enum(PRINTER_STATUSES).optional(),
    supportsColor: z.boolean().optional(),
    supportsA3: z.boolean().optional(),
  })
);

export const syncPrinterQrSchema = z
  .object({
    agentId: z.string().uuid().optional(),
    items: z.array(syncQrItemSchema).max(200).optional(),
    printers: z.array(syncQrItemSchema).max(200).optional(),
  })
  .transform((d) => ({
    agentId: d.agentId,
    items: d.items ?? d.printers ?? [],
  }))
  .refine((d) => d.items.length >= 1, {
    message: 'Danh sách máy in cần đồng bộ không được để trống',
    path: ['items'],
  });

export const dispatchJobSchema = z.object({
  jobId: z.string().uuid('jobId phải là UUID hợp lệ'),
  jobCode: z.string().trim().min(1, 'jobCode là bắt buộc').max(100),
  downloadUrl: z.string().trim().min(1, 'downloadUrl là bắt buộc').max(2000),
  sheets: z.coerce.number().int().min(0),
  options: z.record(z.unknown()).default({}),
});

const rawPrinterEventSchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return val;
    const rawPrinterId = val.printer_id ?? val.printerId ?? null;
    return {
      event_id: val.event_id ?? val.eventId,
      job_id: val.job_id ?? val.jobId,
      printer_id: rawPrinterId !== null && rawPrinterId !== undefined ? String(rawPrinterId) : null,
      event_type: val.event_type ?? val.eventType,
      sheets: val.sheets,
      detail: val.detail ?? null,
      occurred_at: val.occurred_at ?? val.occurredAt,
    };
  },
  z.object({
    event_id: z.string().trim().min(1, 'event_id là bắt buộc').max(100),
    job_id: z.string().uuid('job_id phải là UUID hợp lệ'),
    printer_id: z.string().trim().max(64).nullable().optional().default(null),
    event_type: z.enum(PRINTER_EVENT_TYPES),
    sheets: z.coerce.number().int().min(0),
    detail: z.string().max(1000).nullable().optional().default(null),
    occurred_at: z
      .string()
      .trim()
      .min(1, 'occurred_at là bắt buộc')
      .refine((v) => !Number.isNaN(Date.parse(v)), 'occurred_at phải là thời gian ISO-8601 hợp lệ')
      .transform((v) => new Date(v).toISOString()),
  })
);

export const forwardEventsSchema = z.object({
  events: z.array(rawPrinterEventSchema).max(500, 'Tối đa 500 sự kiện mỗi lần gửi'),
});
