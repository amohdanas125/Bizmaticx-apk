import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { updateShoot } from '@/modules/operations-shoots/service';
import { UpdateShootSchema } from '@/modules/operations-shoots/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid shoot ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid shoot ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateShootSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid shoot update payload', parsed.error.flatten());
    }

    const updated = await updateShoot(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
