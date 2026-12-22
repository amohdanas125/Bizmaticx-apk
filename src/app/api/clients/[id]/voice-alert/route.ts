import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { sendManualClientVoiceAlert } from '@/modules/messaging-automation/dunning';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid client ID');

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin']);
    const { id } = await context.params;
    const parsed = UuidSchema.safeParse(id);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid client ID');
    }

    const result = await sendManualClientVoiceAlert(getDb(), {
      clientId: parsed.data,
      actorUserId: ctx.userId,
    });
    return Response.json({ data: result });
  } catch (error) {
    return handleRouteError(error);
  }
}
