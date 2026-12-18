import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { resetUserPasswordByAdmin } from '@/modules/identity-access/service';
import { ResetPasswordSchema } from '@/modules/identity-access/validators';

export const runtime = 'nodejs';

const UuidParamSchema = z.string().uuid('Invalid user ID');

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidParamSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid user ID');
    }

    const body = await request.json().catch(() => ({}));
    const parsed = ResetPasswordSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid password reset request', parsed.error.flatten());
    }

    const result = await resetUserPasswordByAdmin(
      getDb(),
      ctx,
      idParsed.data,
      parsed.data.temporaryPassword || undefined,
    );
    return Response.json({ data: result });
  } catch (error) {
    return handleRouteError(error);
  }
}
