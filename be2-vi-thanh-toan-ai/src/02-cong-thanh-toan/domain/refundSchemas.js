import { z } from 'zod';

const optionalBoolFromQuery = z.preprocess((val) => {
  if (val === undefined || val === null || val === '') return undefined;
  if (typeof val === 'boolean') return val;
  const normalized = String(val).trim().toLowerCase();
  if (['true', '1', 'yes'].includes(normalized)) return true;
  if (['false', '0', 'no'].includes(normalized)) return false;
  return val;
}, z.boolean().optional());

export const REFUND_STATUSES = Object.freeze([
  'AUTO_APPROVED',
  'PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
  'FAILED',
]);

export const createRefundSchema = z.object({
  jobId: z.string().uuid('jobId phải là UUID hợp lệ'),
  amount: z.coerce
    .number()
    .int('Số tiền hoàn phải là số nguyên')
    .min(0, 'Số tiền hoàn không được âm')
    .max(999_999_999_999)
    .nullable()
    .optional(),
  reason: z.string().trim().min(3, 'Lý do hoàn tiền phải có tối thiểu 3 ký tự').max(1000),
  paymentRef: z.string().trim().min(1).max(255).nullable().optional(),
});

export const paymentRefParamSchema = z.object({
  paymentRef: z.string().trim().min(1, 'paymentRef là bắt buộc').max(255),
});

export const createPaymentRefundSchema = z.object({
  amount: z.coerce
    .number()
    .int('Số tiền hoàn phải là số nguyên')
    .positive('Số tiền hoàn phải lớn hơn 0')
    .max(999_999_999_999),
  reason: z.string().trim().min(1, 'Lý do hoàn tiền là bắt buộc').max(1000),
});

export const refundIdParamSchema = z.object({
  id: z.string().uuid('Mã hoàn tiền (id) phải là UUID hợp lệ'),
});

export const listRefundsQuerySchema = z.object({
  status: z.enum(REFUND_STATUSES).optional(),
  jobId: z.string().uuid().optional(),
  paymentId: z.string().uuid().optional(),
  requestedBy: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const staffIdParamSchema = z.object({
  staffId: z.string().uuid('staffId phải là UUID hợp lệ'),
});

export const listRefundLimitsQuerySchema = z.object({
  staffId: z.string().uuid().optional(),
  activeOnly: optionalBoolFromQuery,
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

const refundLimitValuesShape = {
  perAction: z.coerce.number().int('perAction phải là số nguyên').min(0, 'perAction không được âm').max(999_999_999_999),
  perDay: z.coerce.number().int('perDay phải là số nguyên').min(0, 'perDay không được âm').max(999_999_999_999),
  validFrom: z.string().datetime({ offset: true }).optional(),
  validTo: z.string().datetime({ offset: true }).nullable().optional(),
};

function validateLimitRange(data, ctx) {
  if (data.perDay < data.perAction) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['perDay'],
      message: 'Hạn mức theo ngày (perDay) phải lớn hơn hoặc bằng hạn mức mỗi lần (perAction)',
    });
  }
  if (data.validFrom && data.validTo) {
    if (new Date(data.validTo) <= new Date(data.validFrom)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['validTo'],
        message: 'validTo phải lớn hơn validFrom',
      });
    }
  }
}

export const setRefundLimitSchema = z.object(refundLimitValuesShape).superRefine(validateLimitRange);

export const createRefundLimitSchema = z
  .object({
    staffId: z.string().uuid('staffId phải là UUID hợp lệ'),
    ...refundLimitValuesShape,
  })
  .superRefine(validateLimitRange);
