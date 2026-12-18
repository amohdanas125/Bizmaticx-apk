import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getClientDetail, updateClient } from '@/modules/clients-packages/service';
import { UpdateClientSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid client ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid client ID');
    }

    const detail = await getClientDetail(getDb(), ctx, idParsed.data);
    return Response.json({ data: detail });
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
      return apiError(422, 'VALIDATION_ERROR', 'Invalid client ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateClientSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid client update payload', parsed.error.flatten());
    }

    const updated = await updateClient(getDb(), ctx, idParsed.data, {
      ...parsed.data,
      email: parsed.data.email === '' ? null : parsed.data.email,
      ownerUserId: parsed.data.ownerUserId === '' ? null : parsed.data.ownerUserId,
    });
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
