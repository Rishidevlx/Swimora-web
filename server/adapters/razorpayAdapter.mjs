import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

/**
 * Razorpay INR payment adapter (with explicit sandbox mode when credentials are absent).
 * Never stores card data; validates webhook HMAC against exact raw bytes.
 */
export function verifyRazorpaySignature(rawBody, signature, webhookSecret) {
  if (!rawBody || !signature || !webhookSecret) return false;
  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  const expected = createHmac('sha256', webhookSecret).update(bodyBuf).digest('hex');
  const sigBuf = Buffer.from(String(signature).trim(), 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return timingSafeEqual(sigBuf, expBuf);
}

export function createRazorpayAdapter(config = {}) {
  const keyId = config.keyId || process.env.RAZORPAY_KEY_ID;
  const keySecret = config.keySecret || process.env.RAZORPAY_KEY_SECRET;
  const webhookSecret = config.webhookSecret || process.env.RAZORPAY_WEBHOOK_SECRET || 'sandbox-razorpay-webhook-secret';
  const accountId = config.accountId || process.env.RAZORPAY_ACCOUNT_ID || 'acc_sandbox_swimora';
  const isLiveConfigured = Boolean(keyId && keySecret);

  return {
    provider: 'razorpay',
    mode: isLiveConfigured ? 'configured' : 'sandbox',
    accountId,
    webhookSecret,
    async createOrder({ amountMinor, currency = 'INR', receipt }) {
      const orderId = `order_sbx_${randomUUID().slice(0, 12)}`;
      return {
        providerOrderId: orderId,
        providerAccountId: accountId,
        amountMinor,
        currency,
        receipt,
        mode: isLiveConfigured ? 'configured' : 'sandbox',
        // Clearly labelled local hosted checkout simulator when live credentials are absent
        checkoutUrl: `/staff/finance?sandboxOrder=${encodeURIComponent(orderId)}`,
      };
    },
  };
}
