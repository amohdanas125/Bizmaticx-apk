import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { getMfaEncryptionKey } from '@/lib/env';
import { requireAuth } from '@/modules/identity-access/auth-server';
import { setupMfaForUser } from '@/modules/identity-access/service';

export const runtime = 'nodejs';

export async function POST() {
  try {
    const ctx = await requireAuth();
    const result = await setupMfaForUser(getDb(), ctx, getMfaEncryptionKey());
    return Response.json({ data: result });
  } catch (error) {
    return handleRouteError(error);
  }
}
