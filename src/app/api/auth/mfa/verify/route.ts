import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getMfaEncryptionKey } from '@/lib/env';
import { requireAuth } from '@/modules/identity-access/auth-server';
import { verifyMfaForSession } from '@/modules/identity-access/service';
import { VerifyMfaSchema } from '@/modules/identity-access/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = await request.json().catch(() => null);
    const parsed = VerifyMfaSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid MFA code', parsed.error.flatten());
    }

    await verifyMfaForSession(getDb(), ctx, parsed.data.code, getMfaEncryptionKey());
    return Response.json({ data: { verified: true } });
  } catch (error) {
    return handleRouteError(error);
  }
}
