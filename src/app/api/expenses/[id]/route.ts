import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getExpenseById, updateExpense } from '@/modules/expenses-ledger/service';
import { UpdateExpenseSchema } from '@/modules/expenses-ledger/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid expense ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid expense ID');
    }

    const item = await getExpenseById(getDb(), ctx, idParsed.data);
    return Response.json({ data: item });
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
      return apiError(422, 'VALIDATION_ERROR', 'Invalid expense ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateExpenseSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid expense update payload', parsed.error.flatten());
    }

    const updated = await updateExpense(getDb(), ctx, idParsed.data, {
      ...parsed.data,
      clientId: parsed.data.clientId === '' ? null : parsed.data.clientId,
    });
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
