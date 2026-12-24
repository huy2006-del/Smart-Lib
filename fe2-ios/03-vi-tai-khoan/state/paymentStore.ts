import { useCallback, useEffect, useRef, useState } from 'react';
import { PaymentIntent, PaymentProvider, PaymentStatus, TargetType } from '../services/types';
import { createPaymentIntent, pollPaymentStatus } from '../services/paymentsApi';

export function usePaymentStore() {
  const [intent, setIntent] = useState<PaymentIntent | null>(null);
  const [status, setStatus] = useState<PaymentStatus>('IDLE');
  const [isLocking, setIsLocking] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = useCallback(() => {
    if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; }
  }, []);

  const beginPolling = useCallback((paymentId: string) => {
    stopPolling();
    timerRef.current = setInterval(async () => {
      try {
        const latest = await pollPaymentStatus(paymentId);
        setIntent(latest);
        setStatus(latest.status);
        if (latest.status === 'SUCCESS' || latest.status === 'FAILED' || latest.status === 'EXPIRED') stopPolling();
      } catch {}
    }, 3000);
  }, [stopPolling]);

  const payTarget = useCallback(async (params: {
    targetType: TargetType; targetId: string; amount: number; provider: PaymentProvider;
  }) => {
    if (isLocking || status === 'PENDING') return;
    setIsLocking(true);
    setStatus('CREATING');
    try {
      const idempotencyKey = `${params.targetType}:${params.targetId}:${Date.now()}`;
      const created = await createPaymentIntent({ ...params, idempotencyKey });
      setIntent(created);
      setStatus(created.status);
      if (created.status === 'PENDING') beginPolling(created.id);
    } finally { setIsLocking(false); }
  }, [isLocking, status, beginPolling]);

  useEffect(() => () => stopPolling(), [stopPolling]);
  return { intent, status, isLocking, payTarget, stopPolling };
}
