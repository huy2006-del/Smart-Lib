import { FineItem, PaymentIntent, PaymentProvider, TargetType } from './types';
import { mockFines } from './mocks/fineMocks';
import { mockPayments } from './mocks/paymentMocks';

const USE_MOCK = true;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function fetchFines(): Promise<FineItem[]> {
  if (USE_MOCK) { await wait(300); return mockFines; }
  throw new Error('Connect BE 1 GET /me/fines');
}

export async function createPaymentIntent(input: {
  targetType: TargetType;
  targetId: string;
  amount: number;
  provider: PaymentProvider;
  idempotencyKey: string;
}): Promise<PaymentIntent> {
  if (USE_MOCK) {
    await wait(450);
    return {
      ...mockPayments.pending,
      id: `pay-${Date.now()}`,
      targetType: input.targetType,
      targetId: input.targetId,
      amount: input.amount,
      provider: input.provider,
      idempotencyKey: input.idempotencyKey,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    };
  }
  throw new Error('Connect BE 2 POST /payments or POST /fines/:id/pay');
}

export async function pollPaymentStatus(paymentId: string): Promise<PaymentIntent> {
  if (USE_MOCK) { await wait(350); return { ...mockPayments.success, id: paymentId }; }
  throw new Error('Connect BE 2 GET /payments/:id');
}
