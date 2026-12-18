import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { updateWorkItem } from '@/modules/work-storage/service';
import { UpdateWorkItemSchema } from '@/modules/work-storage/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid work item ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid work item ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateWorkItemSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid work item update payload', parsed.error.flatten());
    }

    const updated = await updateWorkItem(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
