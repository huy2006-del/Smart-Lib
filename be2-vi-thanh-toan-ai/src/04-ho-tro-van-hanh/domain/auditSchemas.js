import { z } from 'zod';

export const createAuditLogSchema = z
  .object({
    actorId: z.string().max(255).nullable().optional(),
    staffId: z.string().max(255).nullable().optional(),
    approvalId: z.string().uuid().nullable().optional(),
    action: z.string().trim().min(1, 'action là bắt buộc').max(120),
    targetType: z.string().trim().max(100).nullable().optional(),
    targetId: z.string().trim().max(255).nullable().optional(),
    targetRef: z.string().trim().max(400).nullable().optional(),
    before: z.unknown().nullable().optional(),
    after: z.unknown().nullable().optional(),
    ip: z.string().trim().max(100).nullable().optional(),
    sourceService: z.enum(['BE1', 'BE2', 'AGENT', 'SCHEDULER']).optional(),
  })
  .refine((d) => Boolean(d.targetRef || d.targetType || d.targetId), {
    message: 'Cần cung cấp targetRef hoặc (targetType / targetId)',
    path: ['targetRef'],
  });

export const listAuditLogsQuerySchema = z.object({
  action: z.string().trim().max(120).optional(),
  staffId: z.string().uuid().optional(),
  approvalId: z.string().uuid().optional(),
  targetType: z.string().trim().max(100).optional(),
  targetRef: z.string().trim().max(400).optional(),
  sourceService: z.enum(['BE1', 'BE2', 'AGENT', 'SCHEDULER']).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const auditIdParamSchema = z.object({
  id: z.string().uuid('Mã nhật ký (id) phải là UUID hợp lệ'),
});

export const auditAlertsQuerySchema = z.object({
  windowHours: z.coerce.number().int().min(1).max(720).default(24),
});
