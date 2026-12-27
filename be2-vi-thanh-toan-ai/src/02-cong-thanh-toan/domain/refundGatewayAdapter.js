import crypto from 'node:crypto';

/**
 * Adapter hoàn tiền qua cổng thanh toán (MoMo / VietQR Sandbox).
 * An toàn idempotent theo `idempotencyKey`.
 */
export function createRefundGatewayAdapter() {
  return {
    async executeRefund({ refundId, payment = null, amount, reason = '', idempotencyKey = null }) {
      const numericAmount = Number(amount || 0);
      if (numericAmount <= 0) {
        return {
          skipped: true,
          provider: payment?.provider || null,
          providerRefundRef: null,
          amount: 0,
        };
      }

      const provider = String(payment?.provider || 'MOMO').toUpperCase();
      const seed = idempotencyKey || refundId || crypto.randomUUID();
      const digest = crypto.createHash('sha256').update(`${provider}:${seed}`).digest('hex').slice(0, 12).toUpperCase();

      return {
        skipped: false,
        provider,
        providerRefundRef: `RF-${provider}-${digest}`,
        amount: numericAmount,
        reason,
        refundedAt: new Date().toISOString(),
      };
    },
  };
}

export const defaultRefundGatewayAdapter = createRefundGatewayAdapter();
