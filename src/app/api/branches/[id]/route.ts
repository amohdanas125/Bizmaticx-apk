import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { updateBranch } from '@/modules/multi-branch-teams/service';
import { UpdateBranchSchema } from '@/modules/multi-branch-teams/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid branch ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid branch ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateBranchSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid branch update payload', parsed.error.flatten());
    }

    const updated = await updateBranch(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
