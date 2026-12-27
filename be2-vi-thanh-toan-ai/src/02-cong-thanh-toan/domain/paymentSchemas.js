import { z } from 'zod';

export const PAYMENT_PROVIDERS = Object.freeze(['MOMO', 'VIETQR']);
export const PAYMENT_REF_TYPES = Object.freeze(['PRINT_JOB', 'FINE']);
export const PAYMENT_STATUSES = Object.freeze(['PENDING', 'SUCCESS', 'FAILED', 'EXPIRED', 'UNMATCHED']);

const providerEnum = z
  .string()
  .trim()
  .transform((v) => v.toUpperCase())
  .refine((v) => PAYMENT_PROVIDERS.includes(v), {
    message: `provider phải thuộc ${PAYMENT_PROVIDERS.join(', ')}`,
  });

export const createPaymentSchema = z.object({
  userId: z.string().uuid('userId phải là UUID hợp lệ'),
  refType: z.enum(PAYMENT_REF_TYPES),
  refId: z.string().uuid('refId phải là UUID hợp lệ'),
  amount: z.coerce.number().int('Số tiền phải là số nguyên').positive('Số tiền thanh toán phải lớn hơn 0').max(999_999_999),
  provider: providerEnum.optional(),
  description: z.string().trim().max(500).optional().default(''),
});

export const retryPaymentSchema = z.object({
  provider: providerEnum.optional(),
});

export const listPaymentsQuerySchema = z.object({
  userId: z.string().uuid().optional(),
  jobId: z.string().uuid().optional(),
  fineId: z.string().uuid().optional(),
  status: z.enum(PAYMENT_STATUSES).optional(),
  provider: providerEnum.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const paymentRefParamSchema = z.object({
  paymentRef: z.string().trim().min(1, 'paymentRef là bắt buộc').max(150),
});

export const webhookPaymentSchema = z
  .object({
    eventKey: z.string().trim().min(1).max(200).optional(),
    eventId: z.string().trim().min(1).max(200).optional(),
    paymentRef: z.string().trim().min(1).max(150).optional(),
    providerRef: z.string().trim().min(1).max(150).optional(),
    status: z.enum(['SUCCESS', 'FAILED', 'EXPIRED']),
    amount: z.coerce.number().int().min(0).optional(),
    signature: z.string().trim().optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((data) => Boolean(data.eventKey || data.eventId), {
    message: 'Thiếu eventKey hoặc eventId trong webhook',
    path: ['eventKey'],
  })
  .refine((data) => Boolean(data.paymentRef || data.providerRef), {
    message: 'Thiếu paymentRef hoặc providerRef trong webhook',
    path: ['paymentRef'],
  });

export const sandboxSimulateSchema = z.object({
  status: z.enum(['SUCCESS', 'FAILED']).default('SUCCESS'),
  eventKey: z.string().trim().min(1).max(200).optional(),
});
