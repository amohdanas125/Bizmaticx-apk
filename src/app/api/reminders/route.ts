import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import {
  createCustomReminderDraft,
  listReminderDispatches,
} from '@/modules/messaging-automation/service';
import { REMINDER_DISPATCH_STATUSES } from '@/modules/messaging-automation/types';
import { CreateCustomReminderSchema } from '@/modules/messaging-automation/validators';

export const runtime = 'nodejs';

const QuerySchema = z.object({
  status: z.enum(REMINDER_DISPATCH_STATUSES).optional(),
  clientId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const parsed = QuerySchema.safeParse({
      status: url.searchParams.get('status') ?? undefined,
      clientId: url.searchParams.get('clientId') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const items = await listReminderDispatches(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateCustomReminderSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid reminder draft payload', parsed.error.flatten());
    }

    const created = await createCustomReminderDraft(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
