import crypto from 'node:crypto';

const DEFAULT_MOMO_SECRET = 'smartlib-momo-sandbox-secret-key';
const DEFAULT_VIETQR_SECRET = 'smartlib-vietqr-sandbox-secret-key';

function sortObjectKeys(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return obj;
  }
  const sorted = {};
  for (const key of Object.keys(obj).sort()) {
    if (key === 'signature') continue;
    sorted[key] = sortObjectKeys(obj[key]);
  }
  return sorted;
}

export function canonicalizeWebhookPayload(payload) {
  return JSON.stringify(sortObjectKeys(payload ?? {}));
}

function safeEqualHex(expected, actual) {
  if (typeof expected !== 'string' || typeof actual !== 'string' || !actual) {
    return false;
  }
  const bufA = Buffer.from(expected, 'utf8');
  const bufB = Buffer.from(actual.trim(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function createSandboxGateway({
  momoSecretKey = process.env.MOMO_SECRET_KEY || DEFAULT_MOMO_SECRET,
  vietqrWebhookSecret = process.env.VIETQR_WEBHOOK_SECRET || DEFAULT_VIETQR_SECRET,
  momoBaseUrl = 'https://test-payment.momo.vn',
} = {}) {
  function getSecret(provider) {
    return String(provider).toUpperCase() === 'VIETQR' ? vietqrWebhookSecret : momoSecretKey;
  }

  function createPaymentIntent({ paymentId, amount, provider = 'MOMO', description = '', expiresAt }) {
    const normalizedProvider = String(provider || 'MOMO').toUpperCase();
    const shortId = String(paymentId || crypto.randomUUID())
      .replace(/-/g, '')
      .slice(0, 12)
      .toUpperCase();
    const nonce = crypto.randomBytes(3).toString('hex').toUpperCase();
    const prefix = normalizedProvider === 'VIETQR' ? 'VQR' : 'MOMO';
    const providerRef = `${prefix}-${shortId}-${nonce}`;
    const payUrl = `${momoBaseUrl.replace(/\/+$/, '')}/pay/${providerRef}?amount=${Number(amount)}`;
    const qrContent = `00020101021238570010A000000727012700069704360112SMARTLIB${Number(amount)}5802VN62${String(
      providerRef.length
    ).padStart(2, '0')}${providerRef}6304ABCD`;

    return {
      provider: normalizedProvider,
      providerRef,
      payUrl,
      qrContent,
      expiresAt: expiresAt instanceof Date ? expiresAt.toISOString() : expiresAt,
      providerPayload: {
        sandbox: true,
        provider: normalizedProvider,
        providerRef,
        amount: Number(amount),
        description,
      },
    };
  }

  function signWebhook(provider, payload) {
    const secret = getSecret(provider);
    const canonical = canonicalizeWebhookPayload(payload);
    return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
  }

  function verifyWebhookSignature(provider, payload, signature) {
    const expected = signWebhook(provider, payload);
    return safeEqualHex(expected, signature);
  }

  return {
    createPaymentIntent,
    signWebhook,
    verifyWebhookSignature,
  };
}
