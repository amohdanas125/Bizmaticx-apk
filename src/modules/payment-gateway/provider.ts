import crypto from 'node:crypto';
import { AppError } from '@/lib/api-error';
import { getPaymentGatewayEnv } from '@/lib/env';
import type { CashfreeEnvironment, GatewayProvider } from './types';

export const CASHFREE_API_VERSION = '2025-01-01';

function timingSafeUtf8Equals(expected: string, actual: string): boolean {
  const cleanActual = actual.trim();
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(cleanActual, 'utf8');
  if (a.length === 0 || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

export function signSandboxPayload(
  providerOrderId: string,
  providerPaymentId: string,
  secret: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${providerOrderId}|${providerPaymentId}`)
    .digest('hex');
}

export function verifySandboxSignature(
  providerOrderId: string,
  providerPaymentId: string,
  signature: string,
  secret?: string | null,
): boolean {
  const resolvedSecret = secret ?? getPaymentGatewayEnv().secretKey;
  if (!resolvedSecret) {
    return false;
  }
  const cleanActual = signature.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(cleanActual)) {
    return false;
  }
  const expected = signSandboxPayload(providerOrderId, providerPaymentId, resolvedSecret);
  return timingSafeUtf8Equals(expected, cleanActual);
}

export function signCashfreeWebhookPayload(
  rawBody: string,
  timestamp: string,
  secret: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestamp.trim()}${rawBody}`, 'utf8')
    .digest('base64');
}

export function verifyCashfreeWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  timestampHeader: string | null | undefined,
  secret?: string | null,
): boolean {
  if (!signatureHeader || !timestampHeader || !timestampHeader.trim()) {
    return false;
  }
  const resolvedSecret = secret ?? getPaymentGatewayEnv().webhookSecret;
  if (!resolvedSecret) {
    return false;
  }
  const expected = signCashfreeWebhookPayload(rawBody, timestampHeader, resolvedSecret);
  return timingSafeUtf8Equals(expected, signatureHeader);
}

export function deriveWebhookEventId(
  rawBody: string,
  timestampHeader?: string | null,
  headerEventId?: string | null,
): string {
  if (headerEventId && headerEventId.trim().length > 0) {
    return headerEventId.trim();
  }
  return `sha256_${crypto
    .createHash('sha256')
    .update(`${timestampHeader?.trim() ?? ''}|${rawBody}`, 'utf8')
    .digest('hex')}`;
}

function sanitizeCustomerPhone(rawPhone?: string | null): string {
  const digits = (rawPhone ?? '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return '9999999999';
}

function sanitizeCustomerId(rawId: string): string {
  return rawId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'bmx_client';
}

function sanitizeOptionalHttpsUrl(url?: string | null): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  return trimmed.startsWith('https://') ? trimmed : undefined;
}

export async function createProviderGatewayOrder(input: {
  amountPaise: number;
  currency: string;
  receiptRef: string;
  customer: {
    id: string;
    name: string;
    phone?: string | null;
    email?: string | null;
  };
  returnUrl?: string | null;
  notifyUrl?: string | null;
  tags?: Record<string, string>;
}): Promise<{
  provider: GatewayProvider;
  environment: CashfreeEnvironment;
  appId: string;
  providerOrderId: string;
  paymentSessionId: string | null;
  checkoutUrl: string | null;
}> {
  const cfg = getPaymentGatewayEnv();

  if (cfg.provider === 'sandbox') {
    const providerOrderId = `sbx_order_${crypto.randomBytes(10).toString('hex')}`;
    return {
      provider: 'sandbox',
      environment: 'sandbox',
      appId: cfg.appId,
      providerOrderId,
      paymentSessionId: null,
      checkoutUrl: null,
    };
  }

  const orderId = `cf_bmx_${crypto.randomBytes(10).toString('hex')}`;
  const orderMeta: Record<string, string> = {};
  const safeReturnUrl = sanitizeOptionalHttpsUrl(input.returnUrl);
  const safeNotifyUrl = sanitizeOptionalHttpsUrl(input.notifyUrl);
  if (safeReturnUrl) orderMeta.return_url = safeReturnUrl;
  if (safeNotifyUrl) orderMeta.notify_url = safeNotifyUrl;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    const res = await fetch(`${cfg.apiBaseUrl}/orders`, {
      method: 'POST',
      headers: {
        'x-api-version': CASHFREE_API_VERSION,
        'x-client-id': cfg.appId,
        'x-client-secret': cfg.secretKey ?? '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        order_id: orderId,
        order_amount: Number((input.amountPaise / 100).toFixed(2)),
        order_currency: input.currency,
        customer_details: {
          customer_id: sanitizeCustomerId(input.customer.id),
          customer_name: input.customer.name.slice(0, 100),
          customer_phone: sanitizeCustomerPhone(input.customer.phone),
          ...(input.customer.email ? { customer_email: input.customer.email.trim() } : {}),
        },
        ...(Object.keys(orderMeta).length > 0 ? { order_meta: orderMeta } : {}),
        order_note: `Invoice ${input.receiptRef}`.slice(0, 120),
        ...(input.tags ? { order_tags: input.tags } : {}),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      throw new AppError(
        502,
        'INTERNAL_ERROR',
        `Cashfree order creation failed (${res.status})${errBody ? `: ${errBody.slice(0, 160)}` : ''}`,
      );
    }

    const json = (await res.json()) as {
      order_id?: string;
      payment_session_id?: string;
    };
    if (!json.payment_session_id) {
      throw new AppError(502, 'INTERNAL_ERROR', 'Cashfree did not return a payment_session_id');
    }

    return {
      provider: 'cashfree',
      environment: cfg.environment,
      appId: cfg.appId,
      providerOrderId: json.order_id ?? orderId,
      paymentSessionId: json.payment_session_id,
      checkoutUrl: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAndVerifyCashfreePaidOrder(
  providerOrderId: string,
  expectedAmountPaise: number,
): Promise<{
  status: 'PAID' | 'PENDING' | 'FAILED';
  cfPaymentId: string;
  amountPaise: number;
  failureReason?: string;
}> {
  const cfg = getPaymentGatewayEnv();
  if (cfg.provider !== 'cashfree' || !cfg.secretKey) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Cashfree credentials are not configured');
  }

  const headers = {
    'x-api-version': CASHFREE_API_VERSION,
    'x-client-id': cfg.appId,
    'x-client-secret': cfg.secretKey,
    'Content-Type': 'application/json',
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);

  try {
    const orderRes = await fetch(
      `${cfg.apiBaseUrl}/orders/${encodeURIComponent(providerOrderId)}`,
      { method: 'GET', headers, signal: controller.signal },
    );
    if (!orderRes.ok) {
      throw new AppError(502, 'INTERNAL_ERROR', `Cashfree order lookup failed (${orderRes.status})`);
    }

    const orderJson = (await orderRes.json()) as {
      order_status?: string;
      order_amount?: number | string;
    };

    const status = String(orderJson.order_status ?? '').toUpperCase();
    if (status === 'EXPIRED' || status === 'TERMINATED') {
      return {
        status: 'FAILED',
        cfPaymentId: '',
        amountPaise: expectedAmountPaise,
        failureReason: `Cashfree order status is ${status}`,
      };
    }

    if (status !== 'PAID') {
      return {
        status: 'PENDING',
        cfPaymentId: '',
        amountPaise: expectedAmountPaise,
        failureReason: `Cashfree order is currently ${status || 'ACTIVE'}`,
      };
    }

    const orderAmountPaise = Math.round(Number(orderJson.order_amount ?? 0) * 100);
    if (orderAmountPaise !== expectedAmountPaise) {
      throw new AppError(409, 'CONFLICT', 'Cashfree order amount does not match invoice balance');
    }

    const paymentsRes = await fetch(
      `${cfg.apiBaseUrl}/orders/${encodeURIComponent(providerOrderId)}/payments`,
      { method: 'GET', headers, signal: controller.signal },
    );
    if (!paymentsRes.ok) {
      throw new AppError(
        502,
        'INTERNAL_ERROR',
        `Cashfree payment lookup failed (${paymentsRes.status})`,
      );
    }

    const paymentsList = (await paymentsRes.json()) as {
      cf_payment_id?: string | number;
      payment_status?: string;
      payment_amount?: number | string;
    }[];

    const successfulPayment = Array.isArray(paymentsList)
      ? paymentsList.find((p) => String(p.payment_status ?? '').toUpperCase() === 'SUCCESS')
      : undefined;

    if (!successfulPayment || successfulPayment.cf_payment_id == null) {
      return {
        status: 'PENDING',
        cfPaymentId: '',
        amountPaise: expectedAmountPaise,
        failureReason: 'Awaiting settled payment attempt from Cashfree',
      };
    }

    return {
      status: 'PAID',
      cfPaymentId: String(successfulPayment.cf_payment_id),
      amountPaise: orderAmountPaise,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function authorizeOrderCapture(
  orderRow: {
    provider: GatewayProvider;
    providerOrderId: string;
    amountPaise: number;
  },
  input: { paymentId?: string | null; signature?: string | null },
  secretOverride?: string,
): Promise<string> {
  if (orderRow.provider === 'cashfree') {
    const verification = await fetchAndVerifyCashfreePaidOrder(
      orderRow.providerOrderId,
      orderRow.amountPaise,
    );
    if (verification.status !== 'PAID') {
      throw new AppError(
        409,
        'CONFLICT',
        verification.failureReason || 'Cashfree payment is not completed yet',
      );
    }
    return verification.cfPaymentId;
  }

  if (!input.paymentId || !input.signature) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Sandbox verification requires paymentId and signature',
    );
  }

  const valid = verifySandboxSignature(
    orderRow.providerOrderId,
    input.paymentId,
    input.signature,
    secretOverride,
  );
  if (!valid) {
    throw new AppError(403, 'FORBIDDEN', 'Invalid gateway payment signature');
  }
  return input.paymentId;
}
