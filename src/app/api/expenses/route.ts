import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createExpense, listExpenses } from '@/modules/expenses-ledger/service';
import {
  EXPENSE_APPROVAL_STATUSES,
  EXPENSE_CATEGORIES,
  EXPENSE_SCOPES,
} from '@/modules/expenses-ledger/types';
import { CreateExpenseSchema } from '@/modules/expenses-ledger/validators';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  expenseScope: z.enum(EXPENSE_SCOPES).optional(),
  approvalStatus: z.enum(EXPENSE_APPROVAL_STATUSES).optional(),
  clientId: z.string().uuid().optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      category: url.searchParams.get('category') ?? undefined,
      expenseScope: url.searchParams.get('expenseScope') ?? undefined,
      approvalStatus: url.searchParams.get('approvalStatus') ?? undefined,
      clientId: url.searchParams.get('clientId') ?? undefined,
      fromDate: url.searchParams.get('fromDate') ?? undefined,
      toDate: url.searchParams.get('toDate') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const items = await listExpenses(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateExpenseSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid expense payload', parsed.error.flatten());
    }

    const created = await createExpense(getDb(), ctx, {
      ...parsed.data,
      clientId: parsed.data.clientId || null,
      contractId: parsed.data.contractId || null,
      nextDueDate: parsed.data.nextDueDate || null,
    });
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
