import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { generateReminderDrafts } from '@/modules/messaging-automation/service';
import { GenerateRemindersSchema } from '@/modules/messaging-automation/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => ({}));
    const parsed = GenerateRemindersSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid generation parameters', parsed.error.flatten());
    }

    const summary = await generateReminderDrafts(getDb(), ctx, parsed.data);
    return Response.json({ data: summary }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
