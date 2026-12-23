import { z } from 'zod';

export const APPROVAL_STATUSES = Object.freeze(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED']);

export const FINANCIAL_ACTION_TYPES = Object.freeze([
  'REFUND_OVER_LIMIT',
  'REFUND_NO_ERROR_LOG',
  'REFUND_READER_LIMIT',
  'PAYMENT_MANUAL_ADJUSTMENT',
]);

export const ADMIN_ONLY_ACTION_TYPES = Object.freeze([
  'FINE_WAIVE_LARGE',
  'CATALOG_NEW_TITLE',
  'BOOK_DISPOSAL',
  'OTHER',
]);

export const ALL_ACTION_TYPES = Object.freeze([
  ...FINANCIAL_ACTION_TYPES,
  ...ADMIN_ONLY_ACTION_TYPES,
]);

export const createApprovalSchema = z.object({
  proposerId: z.string().uuid('proposerId phải là UUID hợp lệ').optional(),
  actionType: z.enum(ALL_ACTION_TYPES),
  targetRef: z.string().trim().min(1, 'targetRef là bắt buộc').max(400),
  reason: z.string().trim().min(3, 'Lý do đề xuất phải có tối thiểu 3 ký tự').max(1000),
  amount: z.coerce.number().int().min(0, 'Số tiền không được âm').max(999_999_999_999).nullable().optional(),
  campusId: z.string().uuid().nullable().optional(),
  payload: z.record(z.unknown()).nullable().optional(),
});

export const decideApprovalSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  note: z.string().trim().max(1000).nullable().optional(),
  reviewerId: z.string().uuid().optional(),
  reviewerRole: z.enum(['ADMIN', 'ACCOUNTANT']).optional(),
});

export const cancelApprovalSchema = z.object({
  note: z.string().trim().max(500).optional(),
});

export const listApprovalsQuerySchema = z.object({
  status: z.enum(APPROVAL_STATUSES).optional(),
  actionType: z.enum(ALL_ACTION_TYPES).optional(),
  proposerId: z.string().uuid().optional(),
  campusId: z.string().uuid().optional(),
  targetRef: z.string().trim().max(400).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const approvalIdParamSchema = z.object({
  id: z.string().uuid('Mã đề xuất (id) phải là UUID hợp lệ'),
});
