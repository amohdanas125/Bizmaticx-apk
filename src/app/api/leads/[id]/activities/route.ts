import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { addLeadActivity, listLeadActivities } from '@/modules/crm-leads/service';
import { AddLeadActivitySchema } from '@/modules/crm-leads/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid lead ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid lead ID');
    }

    const items = await listLeadActivities(getDb(), ctx, idParsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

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

    const body = await request.json().catch(() => null);
    const parsed = AddLeadActivitySchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid activity payload', parsed.error.flatten());
    }

    const created = await addLeadActivity(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
