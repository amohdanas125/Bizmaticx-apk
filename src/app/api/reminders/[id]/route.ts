import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { updateReminderDraft } from '@/modules/messaging-automation/service';
import { UpdateReminderDraftSchema } from '@/modules/messaging-automation/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid reminder ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid reminder ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateReminderDraftSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid reminder update payload', parsed.error.flatten());
    }

    const updated = await updateReminderDraft(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
