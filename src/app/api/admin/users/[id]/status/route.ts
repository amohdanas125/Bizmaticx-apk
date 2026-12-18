import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { updateUserStatusByAdmin } from '@/modules/identity-access/service';
import { UpdateUserStatusSchema } from '@/modules/identity-access/validators';

export const runtime = 'nodejs';

const UuidParamSchema = z.string().uuid('Invalid user ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin']);
    const { id } = await context.params;
    const idParsed = UuidParamSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid user ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateUserStatusSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid status payload', parsed.error.flatten());
    }

    const updated = await updateUserStatusByAdmin(getDb(), ctx, idParsed.data, parsed.data.status);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
