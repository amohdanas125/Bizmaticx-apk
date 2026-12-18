import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { buildSafeObjectKey, getStorageProvider, validateProofUpload } from '@/lib/storage';
import { getPublicLinkMetaForUpload } from '@/modules/billing-payments/pay-links';
import { hashToken } from '@/modules/identity-access/crypto';
import { recordRateLimitHit } from '@/modules/identity-access/rate-limiter';

export const runtime = 'nodejs';

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const db = getDb();
    const rateRes = await recordRateLimitHit(
      db,
      `pub_proof_upload:${hashToken(token.trim())}`,
      10,
      15 * 60 * 1000,
    );
    if (rateRes.limited) {
      return apiError(429, 'RATE_LIMITED', 'Too many uploads. Please wait a few minutes.');
    }

    const meta = await getPublicLinkMetaForUpload(db, token);
    const formData = await request.formData();
    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return apiError(422, 'VALIDATION_ERROR', 'Payment proof screenshot or PDF is required');
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const mimeType = validateProofUpload(buffer, fileEntry.type || 'application/octet-stream');
    const key = buildSafeObjectKey('payment-proofs', meta.clientId, fileEntry.name || 'client-proof');

    const storage = getStorageProvider();
    await storage.putObject({
      key,
      body: buffer,
      contentType: mimeType,
    });

    return Response.json(
      {
        data: {
          proofStorageKey: key,
          proofFilename: fileEntry.name || 'proof',
          proofMimeType: mimeType,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
