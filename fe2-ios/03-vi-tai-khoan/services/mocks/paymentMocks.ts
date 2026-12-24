import { PaymentIntent } from '../types';

export const mockPayments: Record<string, PaymentIntent> = {
  pending: {
    id: 'pay-001',
    targetType: 'PRINT_JOB',
    targetId: 'job-101',
    amount: 4000,
    provider: 'MOMO',
    status: 'PENDING',
    idempotencyKey: 'PRINT_JOB:job-101:attempt-1',
    providerRef: 'MOMO_REF_001',
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
  },
  success: {
    id: 'pay-002',
    targetType: 'FINE',
    targetId: 'fine-201',
    amount: 15000,
    provider: 'VIETQR',
    status: 'SUCCESS',
    idempotencyKey: 'FINE:fine-201:attempt-1',
    providerRef: 'VQR_REF_009',
    expiresAt: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
  },
  expired: {
    id: 'pay-003',
    targetType: 'PRINT_JOB',
    targetId: 'job-103',
    amount: 8000,
    provider: 'VIETQR',
    status: 'EXPIRED',
    idempotencyKey: 'PRINT_JOB:job-103:attempt-1',
    expiresAt: new Date(Date.now() - 3600 * 1000).toISOString(),
    errorCode: 'QUOTE_EXPIRED',
  },
};
