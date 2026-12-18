import crypto from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { DbExecutor } from '@/db';
import { invoicePaymentLinks } from '@/db/schema';
import { getAppBaseUrl } from '@/lib/env';
import {
  decryptMfaSecret,
  encryptMfaSecret,
  generateSessionToken,
  hashToken,
} from '@/modules/identity-access/crypto';

function getPayLinkEncryptionKey(): Buffer {
  const secret =
    process.env.AUTH_SECRET?.trim() ||
    (process.env.NODE_ENV !== 'production' ? 'bizmaticx-dev-paylink-key-material' : '');
  if (!secret) {
    throw new Error('AUTH_SECRET is required to encrypt invoice payment links');
  }
  return crypto.createHmac('sha256', secret).update('bizmaticx-invoice-pay-link-v1').digest();
}

export function buildInvoicePayUrl(rawToken: string): string {
  return `${getAppBaseUrl()}/pay/${rawToken}`;
}

/**
 * Returns the active public payment token for an invoice, creating and encrypting one if absent.
 * Safe under concurrency via partial unique index fallback.
 */
export async function getOrCreateInvoicePayToken(
  executor: DbExecutor,
  invoiceId: string,
  clientId: string,
): Promise<string> {
  const key = getPayLinkEncryptionKey();

  const [existing] = await executor
    .select()
    .from(invoicePaymentLinks)
    .where(and(eq(invoicePaymentLinks.invoiceId, invoiceId), isNull(invoicePaymentLinks.revokedAt)))
    .limit(1);

  if (existing) {
    try {
      return decryptMfaSecret(existing.tokenEncrypted, key);
    } catch {
      // If key rotated, revoke stale link and issue a fresh token below
      await executor
        .update(invoicePaymentLinks)
        .set({ revokedAt: new Date() })
        .where(eq(invoicePaymentLinks.id, existing.id));
    }
  }

  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);
  const tokenEncrypted = encryptMfaSecret(rawToken, key);

  try {
    await executor.insert(invoicePaymentLinks).values({
      invoiceId,
      clientId,
      tokenHash,
      tokenEncrypted,
    });
    return rawToken;
  } catch {
    const [raced] = await executor
      .select()
      .from(invoicePaymentLinks)
      .where(and(eq(invoicePaymentLinks.invoiceId, invoiceId), isNull(invoicePaymentLinks.revokedAt)))
      .limit(1);
    if (raced) {
      return decryptMfaSecret(raced.tokenEncrypted, key);
    }
    throw new Error('Failed to issue invoice payment link token');
  }
}
