import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { addTicketReply, listTicketReplies } from '@/modules/support-notifications/service';
import { AddSupportReplySchema } from '@/modules/support-notifications/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid ticket ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid ticket ID');
    }

    const replies = await listTicketReplies(getDb(), ctx, idParsed.data);
    return Response.json({ data: replies });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid ticket ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = AddSupportReplySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid reply payload', parsed.error.flatten());
    }

    const created = await addTicketReply(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
