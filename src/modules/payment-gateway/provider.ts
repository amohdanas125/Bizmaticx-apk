import crypto from 'node:crypto';
import { AppError } from '@/lib/api-error';
import { getPaymentGatewayEnv } from '@/lib/env';
import type { GatewayProvider } from './types';

function timingSafeHexEquals(expectedHex: string, actualHex: string): boolean {
  const cleanActual = actualHex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(cleanActual) || cleanActual.length !== expectedHex.length) {
    return false;
  }
  const a = Buffer.from(expectedHex, 'utf8');
  const b = Buffer.from(cleanActual, 'utf8');
  return crypto.timingSafeEqual(a, b);
}

export function signCheckoutPayload(
  providerOrderId: string,
  providerPaymentId: string,
  secret: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${providerOrderId}|${providerPaymentId}`)
    .digest('hex');
}

export function verifyCheckoutSignature(
  providerOrderId: string,
  providerPaymentId: string,
  signature: string,
  secret?: string | null,
): boolean {
  const resolvedSecret = secret ?? getPaymentGatewayEnv().keySecret;
  if (!resolvedSecret) {
    return false;
  }
  const expected = signCheckoutPayload(providerOrderId, providerPaymentId, resolvedSecret);
  return timingSafeHexEquals(expected, signature);
}

export function signWebhookBody(rawBody: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
}

export function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret?: string | null,
): boolean {
  if (!signatureHeader) return false;
  const resolvedSecret = secret ?? getPaymentGatewayEnv().webhookSecret;
  if (!resolvedSecret) return false;
  const expected = signWebhookBody(rawBody, resolvedSecret);
  return timingSafeHexEquals(expected, signatureHeader);
}

export function deriveWebhookEventId(rawBody: string, headerEventId?: string | null): string {
  if (headerEventId && headerEventId.trim().length > 0) {
    return headerEventId.trim();
  }
  return `sha256_${crypto.createHash('sha256').update(rawBody, 'utf8').digest('hex')}`;
}

export async function createProviderGatewayOrder(input: {
  amountPaise: number;
  currency: string;
  receiptRef: string;
  notes?: Record<string, string>;
}): Promise<{
  provider: GatewayProvider;
  keyId: string;
  providerOrderId: string;
  checkoutUrl: string | null;
}> {
  const cfg = getPaymentGatewayEnv();

  if (cfg.provider === 'sandbox') {
    const providerOrderId = `sbx_order_${crypto.randomBytes(10).toString('hex')}`;
    return {
      provider: 'sandbox',
      keyId: cfg.keyId,
      providerOrderId,
      checkoutUrl: null,
    };
  }

  const authHeader = Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authHeader}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: input.amountPaise,
        currency: input.currency,
        receipt: input.receiptRef.slice(0, 40),
        notes: input.notes ?? {},
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new AppError(
        502,
        'INTERNAL_ERROR',
        `Payment gateway order creation failed (${res.status})`,
      );
    }

    const json = (await res.json()) as { id?: string };
    if (!json.id) {
      throw new AppError(502, 'INTERNAL_ERROR', 'Payment gateway did not return an order ID');
    }

    return {
      provider: 'razorpay',
      keyId: cfg.keyId,
      providerOrderId: json.id,
      checkoutUrl: null,
    };
  } finally {
    clearTimeout(timer);
  }
}
