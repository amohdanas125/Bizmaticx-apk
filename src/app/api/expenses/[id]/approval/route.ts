import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { reviewExpenseApproval } from '@/modules/expenses-ledger/service';
import { ExpenseApprovalSchema } from '@/modules/expenses-ledger/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid expense ID');

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid expense ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = ExpenseApprovalSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid expense approval payload', parsed.error.flatten());
    }

    const updated = await reviewExpenseApproval(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
