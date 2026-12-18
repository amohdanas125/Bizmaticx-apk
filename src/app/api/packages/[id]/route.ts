import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { updatePackageTemplate } from '@/modules/clients-packages/service';
import { UpdatePackageSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid package ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid package ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdatePackageSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid package update payload', parsed.error.flatten());
    }

    const updated = await updatePackageTemplate(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
