import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { submitPublicProofByToken } from '@/modules/billing-payments/pay-links';
import { SubmitPublicProofSchema } from '@/modules/billing-payments/validators';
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
      `pub_proof_submit:${hashToken(token.trim())}`,
      8,
      15 * 60 * 1000,
    );
    if (rateRes.limited) {
      return apiError(429, 'RATE_LIMITED', 'Too many proof submissions. Please wait a few minutes.');
    }

    const body = await request.json().catch(() => null);
    const parsed = SubmitPublicProofSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid payment proof details', parsed.error.flatten());
    }

    const submitted = await submitPublicProofByToken(db, token, parsed.data);
    return Response.json({ data: submitted }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
