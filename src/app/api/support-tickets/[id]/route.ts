import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getSupportTicketById, updateSupportTicket } from '@/modules/support-notifications/service';
import { UpdateSupportTicketSchema } from '@/modules/support-notifications/validators';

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

    const ticket = await getSupportTicketById(getDb(), ctx, idParsed.data);
    return Response.json({ data: ticket });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid ticket ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateSupportTicketSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid ticket update payload', parsed.error.flatten());
    }

    const updated = await updateSupportTicket(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
