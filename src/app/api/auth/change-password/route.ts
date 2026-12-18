import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireAuth } from '@/modules/identity-access/auth-server';
import { changePassword } from '@/modules/identity-access/service';
import { ChangePasswordSchema } from '@/modules/identity-access/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireAuth();
    const body = await request.json().catch(() => null);
    const parsed = ChangePasswordSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid password change payload', parsed.error.flatten());
    }

    await changePassword(getDb(), ctx, parsed.data);
    return Response.json({ data: { updated: true } });
  } catch (error) {
    return handleRouteError(error);
  }
}
