import crypto from 'node:crypto';
import { z } from 'zod';

const DatabaseEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
});

const AuthSecretSchema = z.object({
  AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
});

const MfaKeySchema = z.object({
  MFA_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, 'MFA_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)'),
});

const BootstrapAdminSchema = z.object({
  BOOTSTRAP_ADMIN_NAME: z.string().trim().min(2).default('BizmaticX Owner'),
  BOOTSTRAP_ADMIN_EMAIL: z.string().trim().email('BOOTSTRAP_ADMIN_EMAIL must be a valid email'),
  BOOTSTRAP_ADMIN_PASSWORD: z
    .string()
    .min(10, 'BOOTSTRAP_ADMIN_PASSWORD must be at least 10 characters'),
});

const LEGACY_PG_SSL_MODES = new Set(['prefer', 'require', 'verify-ca']);

/**
 * Normalizes legacy PostgreSQL `sslmode` values (`prefer`, `require`, `verify-ca`) to
 * `verify-full` so pg-connection-string preserves identical TLS verification without emitting
 * Node security warnings unless `uselibpqcompat=true` is explicitly requested.
 */
export function normalizePostgresSslMode(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
      return rawUrl;
    }
    const useLibpqCompat = parsed.searchParams.get('uselibpqcompat')?.toLowerCase();
    const sslMode = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (useLibpqCompat !== 'true' && sslMode && LEGACY_PG_SSL_MODES.has(sslMode)) {
      parsed.searchParams.set('sslmode', 'verify-full');
      return parsed.toString();
    }
  } catch {
    return rawUrl;
  }
  return rawUrl;
}

export function getDatabaseUrl(): string {
  return normalizePostgresSslMode(DatabaseEnvSchema.parse(process.env).DATABASE_URL);
}

export function getAuthSecret(): string {
  return AuthSecretSchema.parse(process.env).AUTH_SECRET;
}

export function getMfaEncryptionKey(): Buffer {
  const hex = MfaKeySchema.parse(process.env).MFA_ENCRYPTION_KEY;
  return Buffer.from(hex, 'hex');
}

export function getBootstrapAdminEnv() {
  return BootstrapAdminSchema.parse(process.env);
}

export function getPaymentGatewayEnv() {
  const appId = process.env.CASHFREE_APP_ID?.trim() || null;
  const secretKey = process.env.CASHFREE_SECRET_KEY?.trim() || null;
  const rawEnv = process.env.CASHFREE_ENV?.trim().toLowerCase();
  const environment: 'sandbox' | 'production' =
    rawEnv === 'production' || rawEnv === 'prod' ? 'production' : 'sandbox';
  const webhookSecret = process.env.CASHFREE_WEBHOOK_SECRET?.trim() || null;
  const rawAuthSecret = process.env.AUTH_SECRET?.trim();
  const derivedSandboxSecret = rawAuthSecret
    ? crypto.createHmac('sha256', rawAuthSecret).update('bizmaticx-sandbox-gateway').digest('hex')
    : null;
  const sandboxSecret =
    process.env.PAYMENT_GATEWAY_SANDBOX_SECRET?.trim() ||
    derivedSandboxSecret ||
    (process.env.NODE_ENV === 'production' ? null : 'bizmaticx-sandbox-dev-secret-2026');

  const isLiveConfigured = Boolean(appId && secretKey);
  return {
    provider: (isLiveConfigured ? 'cashfree' : 'sandbox') as 'cashfree' | 'sandbox',
    environment,
    apiBaseUrl:
      environment === 'production'
        ? 'https://api.cashfree.com/pg'
        : 'https://sandbox.cashfree.com/pg',
    appId: appId ?? 'cf_local_sandbox',
    secretKey: secretKey ?? sandboxSecret,
    webhookSecret: webhookSecret ?? (isLiveConfigured ? secretKey : sandboxSecret),
  };
}

export function getVapidEnv() {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() || null;
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || null;
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:owner@bizmaticx.com';
  return {
    publicKey,
    privateKey,
    subject,
    isConfigured: Boolean(publicKey && privateKey),
  };
}

export function getCronSecret(): string | null {
  return process.env.CRON_SECRET?.trim() || null;
}

const TRUSTED_PORTAL_HOSTS = new Set(['app.bizmaticx.in', 'bizmaticx-apk-theta.vercel.app']);

export function getAppBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (raw) return raw.replace(/\/+$/, '');
  const vercelProdUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  if (vercelProdUrl) return `https://${vercelProdUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  const vercelUrl = process.env.VERCEL_URL?.trim();
  if (vercelUrl) return `https://${vercelUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  return 'http://localhost:3000';
}

export function resolveRequestBaseUrl(request?: Request): string {
  const configured = getAppBaseUrl();
  if (!request) return configured;

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase();
  const rawHost = forwardedHost || request.headers.get('host')?.trim().toLowerCase() || '';
  const hostname = rawHost.split(':')[0];
  if (hostname && TRUSTED_PORTAL_HOSTS.has(hostname)) {
    return `https://${hostname}`;
  }
  return configured;
}

export interface FirebaseMessagingEnv {
  projectId: string | null;
  clientEmail: string | null;
  privateKey: string | null;
  isConfigured: boolean;
}

export function getFirebaseMessagingEnv(): FirebaseMessagingEnv {
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as {
        project_id?: unknown;
        client_email?: unknown;
        private_key?: unknown;
      };
      const projectId =
        typeof parsed.project_id === 'string' ? parsed.project_id.trim() || null : null;
      const clientEmail =
        typeof parsed.client_email === 'string' ? parsed.client_email.trim() || null : null;
      const privateKey =
        typeof parsed.private_key === 'string'
          ? parsed.private_key.replace(/\\n/g, '\n').trim() || null
          : null;
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey, isConfigured: true };
      }
    } catch {
      // Fall back to individual env variables if JSON is malformed
    }
  }

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim() || null;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim() || null;
  const privateKeyRaw = process.env.FIREBASE_PRIVATE_KEY?.trim() || null;
  const privateKey = privateKeyRaw ? privateKeyRaw.replace(/\\n/g, '\n') : null;

  return {
    projectId,
    clientEmail,
    privateKey,
    isConfigured: Boolean(projectId && clientEmail && privateKey),
  };
}
