import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { updateDeliverableUsage } from '@/modules/clients-packages/service';
import { UpdateDeliverableUsageSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid deliverable ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid deliverable ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateDeliverableUsageSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid deliverable usage payload', parsed.error.flatten());
    }

    const updated = await updateDeliverableUsage(getDb(), ctx, idParsed.data, parsed.data.usageCount);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
