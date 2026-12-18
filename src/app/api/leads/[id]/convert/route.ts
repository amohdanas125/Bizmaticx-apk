import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { convertLeadToClient } from '@/modules/crm-leads/service';
import { ConvertLeadSchema } from '@/modules/crm-leads/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid lead ID');

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid lead ID');
    }

    const body = await request.json().catch(() => ({}));
    const parsed = ConvertLeadSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid conversion payload', parsed.error.flatten());
    }

    const converted = await convertLeadToClient(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: converted }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
