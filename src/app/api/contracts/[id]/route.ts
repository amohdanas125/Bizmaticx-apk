import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getContractById, updateContractOrProposeEdit } from '@/modules/clients-packages/service';
import { UpdateContractSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid contract ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid contract ID');
    }

    const contract = await getContractById(getDb(), ctx, idParsed.data);
    return Response.json({ data: contract });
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
      return apiError(422, 'VALIDATION_ERROR', 'Invalid contract ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateContractSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid contract update payload', parsed.error.flatten());
    }

    const updated = await updateContractOrProposeEdit(getDb(), ctx, idParsed.data, {
      ...parsed.data,
      renewalDate: parsed.data.renewalDate === '' ? null : parsed.data.renewalDate,
    });
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
