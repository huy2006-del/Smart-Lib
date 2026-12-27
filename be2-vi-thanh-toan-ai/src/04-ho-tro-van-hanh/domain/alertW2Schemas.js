import { z } from 'zod';

export const ALERT_TYPES = Object.freeze([
  'REFUND_BURST',
  'SELF_REFUND_ATTEMPT',
  'SELF_APPROVAL_ATTEMPT',
  'MFA_BRUTE_FORCE',
  'APPROVAL_EXECUTION_FAILED',
  'PAYMENT_WEBHOOK_INVALID',
  'PRINTER_ERROR_BURST',
]);

export const ALERT_SEVERITIES = Object.freeze(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
export const ALERT_STATUSES = Object.freeze(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']);

export const evaluateAlertsSchema = z
  .object({
    windowHours: z.coerce.number().int().min(1).max(720).default(24),
    printerErrorThreshold: z.coerce.number().int().min(1).max(100).default(3),
  })
  .default({});

export const listAlertsQuerySchema = z.object({
  status: z.enum(ALERT_STATUSES).optional(),
  severity: z.enum(ALERT_SEVERITIES).optional(),
  alertType: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const alertIdParamSchema = z.object({
  id: z.string().uuid('Mã cảnh báo (id) phải là UUID hợp lệ'),
});

export const acknowledgeAlertSchema = z
  .object({
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .default({});

export const resolveAlertSchema = z
  .object({
    resolutionNote: z.string().trim().max(1000).nullable().optional(),
    note: z.string().trim().max(1000).nullable().optional(),
  })
  .default({});

export const retryFailedApprovalsSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(200).default(50),
    actionType: z.string().trim().min(1).max(100).optional(),
  })
  .default({});
