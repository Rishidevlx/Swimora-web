import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

function envBool(name, fallback) {
  const val = process.env[name];
  if (val === undefined || val === '') return fallback;
  const norm = String(val).trim().toLowerCase();
  return norm === '1' || norm === 'true' || norm === 'yes' || norm === 'on';
}

/**
 * Workstream separation:
 *   CORE features are always enabled.
 *   REQUESTED ADDITIONS are independently toggleable and disabled in production
 *   until configured and explicitly approved.
 */
export function getFeatureFlags(overrides = {}) {
  const isProd = process.env.NODE_ENV === 'production';
  const defaultOptional = !isProd;
  return {
    ENABLE_CUSTOM_ROLES: overrides.ENABLE_CUSTOM_ROLES ?? envBool('ENABLE_CUSTOM_ROLES', defaultOptional),
    ENABLE_ADMISSIONS_INBOX: overrides.ENABLE_ADMISSIONS_INBOX ?? envBool('ENABLE_ADMISSIONS_INBOX', true),
    ENABLE_AI_SUPPORT: overrides.ENABLE_AI_SUPPORT ?? envBool('ENABLE_AI_SUPPORT', defaultOptional),
    ENABLE_CALENDLY: overrides.ENABLE_CALENDLY ?? envBool('ENABLE_CALENDLY', defaultOptional),
    ENABLE_ONLINE_PAYMENTS: overrides.ENABLE_ONLINE_PAYMENTS ?? envBool('ENABLE_ONLINE_PAYMENTS', defaultOptional),
    WHATSAPP_ATTENDANCE_REMINDER_SENDING:
      overrides.WHATSAPP_ATTENDANCE_REMINDER_SENDING ?? envBool('WHATSAPP_ATTENDANCE_REMINDER_SENDING', false),
  };
}

export function getProviderConfig() {
  return {
    whatsapp: {
      mode: process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID ? 'configured' : 'sandbox',
      configured: Boolean(process.env.WHATSAPP_ACCESS_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
      webhookVerifyTokenSet: Boolean(process.env.WHATSAPP_VERIFY_TOKEN),
      apiSecretMasked: maskSecret(process.env.WHATSAPP_ACCESS_TOKEN),
    },
    razorpay: {
      mode: process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET ? 'configured' : 'sandbox',
      configured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      keyIdMasked: maskSecret(process.env.RAZORPAY_KEY_ID),
      keySecretMasked: maskSecret(process.env.RAZORPAY_KEY_SECRET),
      webhookSecretMasked: maskSecret(process.env.RAZORPAY_WEBHOOK_SECRET),
      accountId: process.env.RAZORPAY_ACCOUNT_ID || 'acc_sandbox_swimora',
    },
    calendly: {
      mode: process.env.CALENDLY_API_TOKEN && process.env.CALENDLY_BOOKING_URL ? 'configured' : 'sandbox',
      configured: Boolean(process.env.CALENDLY_API_TOKEN && process.env.CALENDLY_BOOKING_URL),
      bookingUrl: process.env.CALENDLY_BOOKING_URL || null,
      webhookSecretMasked: maskSecret(process.env.CALENDLY_WEBHOOK_SIGNING_KEY),
    },
    ai: {
      mode: process.env.AI_PROVIDER_API_KEY ? 'configured' : 'local_extractive',
      configured: Boolean(process.env.AI_PROVIDER_API_KEY),
      apiKeyMasked: maskSecret(process.env.AI_PROVIDER_API_KEY),
    },
  };
}

export function maskSecret(value) {
  if (!value || typeof value !== 'string') return '(not configured)';
  const trimmed = value.trim();
  if (!trimmed) return '(not configured)';
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-3)}`;
}

function deriveKey(rawKey) {
  const source = rawKey || process.env.SWIMORA_SECRETS_KEY || 'local-dev-only-unencrypted-key-placeholder';
  return createHash('sha256').update(source).digest();
}

export function encryptSecret(plainText, rawKey) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(rawKey), iv);
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64')}.${tag.toString('base64')}.${encrypted.toString('base64')}`;
}

export function decryptSecret(cipherText, rawKey) {
  const [ivB64, tagB64, dataB64] = String(cipherText || '').split('.');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('Invalid encrypted secret format.');
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(rawKey), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}
