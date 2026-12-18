import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createSupportTicket, listSupportTickets } from '@/modules/support-notifications/service';
import { SUPPORT_STATUSES } from '@/modules/support-notifications/types';
import { CreateSupportTicketSchema } from '@/modules/support-notifications/validators';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  status: z.enum(SUPPORT_STATUSES).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid ticket query parameters', parsed.error.flatten());
    }

    const items = await listSupportTickets(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const body = await request.json().catch(() => null);
    const parsed = CreateSupportTicketSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid support ticket payload', parsed.error.flatten());
    }

    const created = await createSupportTicket(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
