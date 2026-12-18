import { and, desc, eq, gte, inArray, lte, ne, or } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import { clients, expenses } from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  assertClientAccess,
  assertHasRole,
  requireOwnerApproval,
} from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import type { PaymentMode } from '@/modules/billing-payments/types';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { computeNextRecurringDueDate, emptyCategoryTotals } from './calculations';
import type { ExpenseSummaryMetrics } from './contracts';
import type {
  ExpenseApprovalStatus,
  ExpenseCategory,
  ExpenseRecord,
  ExpenseScope,
  RecurrenceInterval,
} from './types';

async function assertCanAccessExpense(
  db: AppDatabase,
  ctx: AuthContext,
  row: typeof expenses.$inferSelect,
): Promise<void> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  if (ctx.role === 'super_admin') return;

  if (row.category === 'salaries') {
    throw new AppError(403, 'FORBIDDEN', 'Salary records are restricted to Owner only');
  }
  if (row.createdBy === ctx.userId) return;

  if (row.clientId) {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    assertClientAccess(ctx, row.clientId, assigned);
    return;
  }

  throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this expense');
}

export async function listExpenses(
  db: AppDatabase,
  ctx: AuthContext,
  filters: {
    category?: ExpenseCategory;
    expenseScope?: ExpenseScope;
    approvalStatus?: ExpenseApprovalStatus;
    clientId?: string;
    fromDate?: string;
    toDate?: string;
  } = {},
): Promise<ExpenseRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const conditions = [];

  if (ctx.role !== 'super_admin') {
    if (filters.category === 'salaries') {
      throw new AppError(403, 'FORBIDDEN', 'Salary records are restricted to Owner only');
    }
    conditions.push(ne(expenses.category, 'salaries'));
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length > 0) {
      conditions.push(or(eq(expenses.createdBy, ctx.userId), inArray(expenses.clientId, assigned)));
    } else {
      conditions.push(eq(expenses.createdBy, ctx.userId));
    }
  }

  if (filters.category) conditions.push(eq(expenses.category, filters.category));
  if (filters.expenseScope) conditions.push(eq(expenses.expenseScope, filters.expenseScope));
  if (filters.approvalStatus) conditions.push(eq(expenses.approvalStatus, filters.approvalStatus));
  if (filters.clientId) conditions.push(eq(expenses.clientId, filters.clientId));
  if (filters.fromDate) conditions.push(gte(expenses.expenseDate, filters.fromDate));
  if (filters.toDate) conditions.push(lte(expenses.expenseDate, filters.toDate));

  const rows = await db
    .select({
      expense: expenses,
      clientName: clients.businessName,
    })
    .from(expenses)
    .leftJoin(clients, eq(expenses.clientId, clients.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));

  return rows.map((r) => ({
    ...r.expense,
    clientName: r.clientName ?? null,
  }));
}

export async function getExpenseById(
  db: AppDatabase,
  ctx: AuthContext,
  expenseId: string,
): Promise<ExpenseRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [row] = await db
    .select({
      expense: expenses,
      clientName: clients.businessName,
    })
    .from(expenses)
    .leftJoin(clients, eq(expenses.clientId, clients.id))
    .where(eq(expenses.id, expenseId))
    .limit(1);

  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }

  await assertCanAccessExpense(db, ctx, row.expense);
  return {
    ...row.expense,
    clientName: row.clientName ?? null,
  };
}

export async function createExpense(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    category: ExpenseCategory;
    expenseScope: ExpenseScope;
    amountPaise: number;
    expenseDate: string;
    paidTo: string;
    mode: PaymentMode;
    reference?: string | null;
    clientId?: string | null;
    contractId?: string | null;
    projectTag?: string | null;
    notes?: string | null;
    receiptStorageKey?: string | null;
    receiptFilename?: string | null;
    receiptMimeType?: string | null;
    isRecurring?: boolean;
    recurrenceInterval?: RecurrenceInterval | null;
    nextDueDate?: string | null;
    initialStatus?: 'draft' | 'submitted' | 'approved' | 'paid';
  },
): Promise<ExpenseRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  if (ctx.role !== 'super_admin' && input.category === 'salaries') {
    throw new AppError(403, 'FORBIDDEN', 'Only the Owner can record salary expenses');
  }

  const desiredStatus = input.initialStatus ?? 'submitted';
  if (ctx.role !== 'super_admin' && (desiredStatus === 'approved' || desiredStatus === 'paid')) {
    throw new AppError(403, 'FORBIDDEN', 'Only the Owner can approve or mark expenses as paid');
  }

  if (input.expenseScope !== 'company_overhead') {
    if (!input.clientId) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Client selection is required for client reimbursable or bundled ad spend expenses',
      );
    }
    const [clientRow] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, input.clientId))
      .limit(1);
    if (!clientRow) {
      throw new AppError(404, 'NOT_FOUND', 'Client not found');
    }
    if (ctx.role !== 'super_admin') {
      const assigned = await listAssignedClientIds(db, ctx.userId);
      assertClientAccess(ctx, input.clientId, assigned);
    }
  }

  const isRecurring = Boolean(input.isRecurring);
  const recurrenceInterval = isRecurring ? (input.recurrenceInterval ?? null) : null;
  if (isRecurring && !recurrenceInterval) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Recurrence interval is required');
  }
  const nextDueDate = isRecurring
    ? input.nextDueDate?.trim() || computeNextRecurringDueDate(input.expenseDate, recurrenceInterval!)
    : null;

  const now = new Date();
  const createdId = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(expenses)
      .values({
        category: input.category,
        expenseScope: input.expenseScope,
        amountPaise: input.amountPaise,
        expenseDate: input.expenseDate,
        paidTo: input.paidTo.trim(),
        mode: input.mode,
        reference: input.reference?.trim() || null,
        clientId: input.clientId || null,
        contractId: input.contractId || null,
        projectTag: input.projectTag?.trim() || null,
        notes: input.notes?.trim() || null,
        receiptStorageKey: input.receiptStorageKey || null,
        receiptFilename: input.receiptFilename || null,
        receiptMimeType: input.receiptMimeType || null,
        isRecurring,
        recurrenceInterval,
        nextDueDate,
        approvalStatus: desiredStatus,
        createdBy: ctx.userId,
        submittedAt: desiredStatus !== 'draft' ? now : null,
        approvedBy: desiredStatus === 'approved' || desiredStatus === 'paid' ? ctx.userId : null,
        approvedAt: desiredStatus === 'approved' || desiredStatus === 'paid' ? now : null,
        paidBy: desiredStatus === 'paid' ? ctx.userId : null,
        paidAt: desiredStatus === 'paid' ? input.expenseDate : null,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'expense.created',
      entityType: 'expense',
      entityId: inserted.id,
      afterJson: {
        category: inserted.category,
        expenseScope: inserted.expenseScope,
        amountPaise: inserted.amountPaise,
        approvalStatus: inserted.approvalStatus,
      },
    });

    return inserted.id;
  });

  return getExpenseById(db, ctx, createdId);
}

export async function updateExpense(
  db: AppDatabase,
  ctx: AuthContext,
  expenseId: string,
  patch: Partial<{
    category: ExpenseCategory;
    expenseScope: ExpenseScope;
    amountPaise: number;
    expenseDate: string;
    paidTo: string;
    mode: PaymentMode;
    reference: string | null;
    clientId: string | null;
    projectTag: string | null;
    notes: string | null;
    receiptStorageKey: string | null;
    receiptFilename: string | null;
    receiptMimeType: string | null;
  }>,
): Promise<ExpenseRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db.select().from(expenses).where(eq(expenses.id, expenseId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  await assertCanAccessExpense(db, ctx, existing);

  if (existing.approvalStatus !== 'draft' && existing.approvalStatus !== 'rejected') {
    throw new AppError(
      409,
      'CONFLICT',
      'Only draft or rejected expenses can be edited',
    );
  }
  if (ctx.role !== 'super_admin' && patch.category === 'salaries') {
    throw new AppError(403, 'FORBIDDEN', 'Only the Owner can record salary expenses');
  }

  const nextScope = patch.expenseScope ?? existing.expenseScope;
  const nextClientId = patch.clientId !== undefined ? patch.clientId || null : existing.clientId;
  if (nextScope !== 'company_overhead' && !nextClientId) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Client selection is required for client reimbursable or bundled ad spend expenses',
    );
  }

  await db.transaction(async (tx) => {
    const [updated] = await tx
      .update(expenses)
      .set({
        category: patch.category ?? existing.category,
        expenseScope: nextScope,
        amountPaise: patch.amountPaise ?? existing.amountPaise,
        expenseDate: patch.expenseDate ?? existing.expenseDate,
        paidTo: patch.paidTo !== undefined ? patch.paidTo.trim() : existing.paidTo,
        mode: patch.mode ?? existing.mode,
        reference:
          patch.reference !== undefined ? patch.reference?.trim() || null : existing.reference,
        clientId: nextClientId,
        projectTag:
          patch.projectTag !== undefined ? patch.projectTag?.trim() || null : existing.projectTag,
        notes: patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes,
        receiptStorageKey:
          patch.receiptStorageKey !== undefined
            ? patch.receiptStorageKey
            : existing.receiptStorageKey,
        receiptFilename:
          patch.receiptFilename !== undefined ? patch.receiptFilename : existing.receiptFilename,
        receiptMimeType:
          patch.receiptMimeType !== undefined ? patch.receiptMimeType : existing.receiptMimeType,
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, expenseId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'expense.updated',
      entityType: 'expense',
      entityId: expenseId,
      beforeJson: { amountPaise: existing.amountPaise, category: existing.category },
      afterJson: { amountPaise: updated.amountPaise, category: updated.category },
    });
  });

  return getExpenseById(db, ctx, expenseId);
}

export async function submitExpense(
  db: AppDatabase,
  ctx: AuthContext,
  expenseId: string,
): Promise<ExpenseRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db.select().from(expenses).where(eq(expenses.id, expenseId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  await assertCanAccessExpense(db, ctx, existing);

  if (existing.approvalStatus !== 'draft' && existing.approvalStatus !== 'rejected') {
    throw new AppError(409, 'CONFLICT', 'Only draft or rejected expenses can be submitted');
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .update(expenses)
      .set({
        approvalStatus: 'submitted',
        submittedAt: now,
        rejectionReason: null,
        updatedAt: now,
      })
      .where(eq(expenses.id, expenseId));

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'expense.submitted',
      entityType: 'expense',
      entityId: expenseId,
      beforeJson: { approvalStatus: existing.approvalStatus },
      afterJson: { approvalStatus: 'submitted' },
    });
  });

  return getExpenseById(db, ctx, expenseId);
}

export async function reviewExpenseApproval(
  db: AppDatabase,
  ctx: AuthContext,
  expenseId: string,
  input: {
    decision: 'approve' | 'mark_paid' | 'reject';
    paidAt?: string;
    reference?: string | null;
    rejectionReason?: string | null;
  },
): Promise<ExpenseRecord> {
  requireOwnerApproval(ctx);

  const [existing] = await db.select().from(expenses).where(eq(expenses.id, expenseId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Expense not found');
  }
  if (existing.approvalStatus === 'paid') {
    throw new AppError(409, 'CONFLICT', 'Paid expense cannot be modified');
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    if (input.decision === 'approve') {
      if (existing.approvalStatus !== 'submitted' && existing.approvalStatus !== 'draft') {
        throw new AppError(409, 'CONFLICT', 'Expense is not awaiting approval');
      }
      await tx
        .update(expenses)
        .set({
          approvalStatus: 'approved',
          approvedBy: ctx.userId,
          approvedAt: now,
          updatedAt: now,
        })
        .where(eq(expenses.id, expenseId));

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'expense.approved',
        entityType: 'expense',
        entityId: expenseId,
        beforeJson: { approvalStatus: existing.approvalStatus },
        afterJson: { approvalStatus: 'approved' },
      });
    } else if (input.decision === 'mark_paid') {
      if (
        existing.approvalStatus !== 'submitted' &&
        existing.approvalStatus !== 'approved' &&
        existing.approvalStatus !== 'draft'
      ) {
        throw new AppError(409, 'CONFLICT', 'Rejected expense cannot be marked paid directly');
      }
      const paidDate = input.paidAt ?? getIstTodayIso();
      await tx
        .update(expenses)
        .set({
          approvalStatus: 'paid',
          approvedBy: existing.approvedBy ?? ctx.userId,
          approvedAt: existing.approvedAt ?? now,
          paidBy: ctx.userId,
          paidAt: paidDate,
          reference: input.reference !== undefined ? input.reference?.trim() || null : existing.reference,
          updatedAt: now,
        })
        .where(eq(expenses.id, expenseId));

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'expense.paid',
        entityType: 'expense',
        entityId: expenseId,
        beforeJson: { approvalStatus: existing.approvalStatus },
        afterJson: { approvalStatus: 'paid', paidAt: paidDate },
      });
    } else {
      await tx
        .update(expenses)
        .set({
          approvalStatus: 'rejected',
          rejectionReason: input.rejectionReason?.trim() || 'Rejected by Owner',
          updatedAt: now,
        })
        .where(eq(expenses.id, expenseId));

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'expense.rejected',
        entityType: 'expense',
        entityId: expenseId,
        beforeJson: { approvalStatus: existing.approvalStatus },
        afterJson: { approvalStatus: 'rejected', reason: input.rejectionReason?.trim() || null },
      });
    }
  });

  return getExpenseById(db, ctx, expenseId);
}

export async function generateNextRecurringExpense(
  db: AppDatabase,
  ctx: AuthContext,
  templateExpenseId: string,
): Promise<ExpenseRecord> {
  requireOwnerApproval(ctx);

  const [template] = await db
    .select()
    .from(expenses)
    .where(eq(expenses.id, templateExpenseId))
    .limit(1);
  if (!template) {
    throw new AppError(404, 'NOT_FOUND', 'Recurring expense template not found');
  }
  if (!template.isRecurring || !template.recurrenceInterval) {
    throw new AppError(422, 'VALIDATION_ERROR', 'This expense is not configured as recurring');
  }

  const cycleDate =
    template.nextDueDate ??
    computeNextRecurringDueDate(template.expenseDate, template.recurrenceInterval);
  const followingDueDate = computeNextRecurringDueDate(cycleDate, template.recurrenceInterval);

  const createdId = await db.transaction(async (tx) => {
    const now = new Date();
    const [inserted] = await tx
      .insert(expenses)
      .values({
        category: template.category,
        expenseScope: template.expenseScope,
        amountPaise: template.amountPaise,
        expenseDate: cycleDate,
        paidTo: template.paidTo,
        mode: template.mode,
        clientId: template.clientId,
        contractId: template.contractId,
        projectTag: template.projectTag,
        notes: template.notes,
        isRecurring: false,
        approvalStatus: 'submitted',
        createdBy: ctx.userId,
        submittedAt: now,
      })
      .returning();

    await tx
      .update(expenses)
      .set({ nextDueDate: followingDueDate, updatedAt: now })
      .where(eq(expenses.id, template.id));

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'expense.recurring_generated',
      entityType: 'expense',
      entityId: inserted.id,
      afterJson: {
        sourceExpenseId: template.id,
        expenseDate: cycleDate,
        nextTemplateDueDate: followingDueDate,
      },
    });

    return inserted.id;
  });

  return getExpenseById(db, ctx, createdId);
}

export async function getExpenseSummary(
  db: AppDatabase,
  ctx: AuthContext,
  range: { fromDate?: string; toDate?: string } = {},
): Promise<ExpenseSummaryMetrics> {
  const rows = await listExpenses(db, ctx, {
    fromDate: range.fromDate,
    toDate: range.toDate,
  });

  const byCategoryPaise = emptyCategoryTotals();
  let overheadPaidPaise = 0;
  let overheadApprovedPendingPayPaise = 0;
  let clientReimbursablePaidPaise = 0;
  let clientIncludedAdSpendPaidPaise = 0;

  for (const row of rows) {
    if (row.approvalStatus === 'paid') {
      byCategoryPaise[row.category] += row.amountPaise;
      if (row.expenseScope === 'company_overhead') {
        overheadPaidPaise += row.amountPaise;
      } else if (row.expenseScope === 'client_reimbursable') {
        clientReimbursablePaidPaise += row.amountPaise;
      } else if (row.expenseScope === 'client_included_ad_spend') {
        clientIncludedAdSpendPaidPaise += row.amountPaise;
      }
    } else if (row.approvalStatus === 'approved' && row.expenseScope === 'company_overhead') {
      overheadApprovedPendingPayPaise += row.amountPaise;
    }
  }

  return {
    overheadPaidPaise,
    overheadApprovedPendingPayPaise,
    clientReimbursablePaidPaise,
    clientIncludedAdSpendPaidPaise,
    byCategoryPaise,
  };
}
