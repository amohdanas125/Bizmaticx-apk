import { and, desc, eq, gte, inArray, isNull, lte, ne, sql } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  clientContracts,
  clients,
  creditNotesRefunds,
  invoiceLineItems,
  invoiceSequences,
  invoices,
  notifications,
  payments,
  reminderDispatches,
  users,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { handlePaymentSettlementSideEffects } from './settlement-effects';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  assertClientAccess,
  assertHasRole,
  requireOwnerApproval,
} from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import {
  classifyAgingBucket,
  computeInvoiceBalanceAndStatus,
  computeInvoiceTotals,
  formatInvoiceNumber,
  formatInvoicePrefixForYear,
  type InvoiceLineItemInput,
} from './calculations';
import type {
  AgingBucketKey,
  AgingReport,
  CreditNoteEntryType,
  CreditNoteRecord,
  InvoiceStatus,
  InvoiceWithItems,
  PaymentMode,
  PaymentRecord,
} from './types';
import type { BillingSummaryMetrics, ClientBillingOverview } from './contracts';

function getPgErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string') return code;
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === 'string') return causeCode;
  }
  return null;
}

async function assertScopedClientAccess(
  db: DbExecutor,
  ctx: AuthContext,
  targetClientId: string,
): Promise<void> {
  if (ctx.role === 'super_admin' || ctx.role === 'client') {
    assertClientAccess(ctx, targetClientId);
    return;
  }
  const assignedIds = await listAssignedClientIds(db, ctx.userId);
  assertClientAccess(ctx, targetClientId, assignedIds);
}

async function nextInvoiceNumber(executor: DbExecutor, issueDateIso: string): Promise<string> {
  const prefixYear = formatInvoicePrefixForYear(issueDateIso);
  const [seq] = await executor
    .insert(invoiceSequences)
    .values({ prefixYear, lastNumber: 1 })
    .onConflictDoUpdate({
      target: invoiceSequences.prefixYear,
      set: {
        lastNumber: sql`${invoiceSequences.lastNumber} + 1`,
      },
    })
    .returning();

  return formatInvoiceNumber(issueDateIso, seq.lastNumber);
}

async function notifyClientUsers(
  executor: DbExecutor,
  clientId: string,
  entry: { type: string; title: string; body: string },
): Promise<void> {
  const clientUsers = await executor
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.clientId, clientId), eq(users.role, 'client'), eq(users.status, 'active')));

  if (clientUsers.length === 0) return;

  await executor.insert(notifications).values(
    clientUsers.map((u) => ({
      userId: u.id,
      type: entry.type,
      title: entry.title,
      body: entry.body,
    })),
  );
}

async function hydrateInvoices(
  db: DbExecutor,
  invoiceRows: Array<{
    invoice: typeof invoices.$inferSelect;
    clientName?: string;
  }>,
): Promise<InvoiceWithItems[]> {
  if (invoiceRows.length === 0) return [];
  const ids = invoiceRows.map((r) => r.invoice.id);
  const itemRows = await db
    .select()
    .from(invoiceLineItems)
    .where(inArray(invoiceLineItems.invoiceId, ids));

  const itemsByInvoice = new Map<string, (typeof invoiceLineItems.$inferSelect)[]>();
  for (const item of itemRows) {
    const arr = itemsByInvoice.get(item.invoiceId) ?? [];
    arr.push(item);
    itemsByInvoice.set(item.invoiceId, arr);
  }

  return invoiceRows.map(({ invoice, clientName }) => ({
    id: invoice.id,
    clientId: invoice.clientId,
    clientName,
    contractId: invoice.contractId,
    invoiceNo: invoice.invoiceNo,
    issueDate: invoice.issueDate,
    dueDate: invoice.dueDate,
    subtotalPaise: invoice.subtotalPaise,
    discountPaise: invoice.discountPaise,
    taxPaise: invoice.taxPaise,
    totalPaise: invoice.totalPaise,
    includedAdBudgetPaise: invoice.includedAdBudgetPaise,
    paidPaise: invoice.paidPaise,
    creditedPaise: invoice.creditedPaise,
    outstandingPaise: invoice.outstandingPaise,
    status: invoice.status,
    notes: invoice.notes,
    createdBy: invoice.createdBy,
    approvedBy: invoice.approvedBy,
    approvedAt: invoice.approvedAt,
    autoRemindersPaused: invoice.autoRemindersPaused,
    remindersPausedUntil: invoice.remindersPausedUntil ?? null,
    remindersPauseReason: invoice.remindersPauseReason ?? null,
    dunningStage: invoice.dunningStage ?? null,
    lastRemindedAt: invoice.lastRemindedAt ?? null,
    cancelledReason: invoice.cancelledReason,
    createdAt: invoice.createdAt,
    updatedAt: invoice.updatedAt,
    lineItems: (itemsByInvoice.get(invoice.id) ?? []).map((li) => ({
      id: li.id,
      invoiceId: li.invoiceId,
      description: li.description,
      itemType: li.itemType,
      quantity: li.quantity,
      unitPricePaise: li.unitPricePaise,
      amountPaise: li.amountPaise,
    })),
  }));
}

export async function listInvoices(
  db: AppDatabase,
  ctx: AuthContext,
  params: { clientId?: string; status?: InvoiceStatus; pendingApprovalOnly?: boolean } = {},
): Promise<InvoiceWithItems[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const conditions = [];
  if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(invoices.clientId, assigned));
  }
  if (params.clientId) conditions.push(eq(invoices.clientId, params.clientId));
  if (params.status) conditions.push(eq(invoices.status, params.status));
  if (params.pendingApprovalOnly) {
    conditions.push(eq(invoices.status, 'pending_owner_approval'));
  }

  const rows = await db
    .select({ invoice: invoices, clientName: clients.businessName })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(invoices.issueDate), desc(invoices.createdAt));

  return hydrateInvoices(db, rows);
}

export async function getInvoiceById(
  db: AppDatabase,
  ctx: AuthContext,
  invoiceId: string,
): Promise<InvoiceWithItems> {
  const [row] = await db
    .select({ invoice: invoices, clientName: clients.businessName })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .where(eq(invoices.id, invoiceId))
    .limit(1);

  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
  }
  await assertScopedClientAccess(db, ctx, row.invoice.clientId);

  if (
    ctx.role === 'client' &&
    (row.invoice.status === 'draft' || row.invoice.status === 'pending_owner_approval')
  ) {
    throw new AppError(403, 'FORBIDDEN', 'This invoice is not yet issued');
  }

  const [hydrated] = await hydrateInvoices(db, [row]);
  return hydrated;
}

export async function createInvoice(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    contractId?: string | null;
    issueDate: string;
    dueDate: string;
    discountPaise: number;
    saveAsDraft?: boolean;
    notes?: string | null;
    lineItems: readonly InvoiceLineItemInput[];
  },
): Promise<InvoiceWithItems> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, input.clientId);

  if (input.dueDate < input.issueDate) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Due date cannot precede invoice issue date');
  }

  const [clientRow] = await db.select().from(clients).where(eq(clients.id, input.clientId)).limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  if (input.contractId) {
    const [contractRow] = await db
      .select({ id: clientContracts.id, clientId: clientContracts.clientId })
      .from(clientContracts)
      .where(eq(clientContracts.id, input.contractId))
      .limit(1);
    if (!contractRow) {
      throw new AppError(404, 'NOT_FOUND', 'Contract not found');
    }
    if (contractRow.clientId !== input.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Contract does not belong to this client');
    }
  }

  const computed = computeInvoiceTotals({
    lineItems: input.lineItems,
    discountPaise: input.discountPaise,
    taxPaise: 0,
  });

  const isOwner = ctx.role === 'super_admin';
  const initialStatus: InvoiceStatus = input.saveAsDraft
    ? 'draft'
    : isOwner
      ? 'issued'
      : 'pending_owner_approval';

  const createdId = await db.transaction(async (tx) => {
    const invoiceNo = await nextInvoiceNumber(tx, input.issueDate);
    const [inserted] = await tx
      .insert(invoices)
      .values({
        clientId: input.clientId,
        contractId: input.contractId || null,
        invoiceNo,
        issueDate: input.issueDate,
        dueDate: input.dueDate,
        subtotalPaise: computed.subtotalPaise,
        discountPaise: computed.discountPaise,
        taxPaise: computed.taxPaise,
        totalPaise: computed.totalPaise,
        includedAdBudgetPaise: computed.includedAdBudgetPaise,
        paidPaise: 0,
        creditedPaise: 0,
        outstandingPaise: computed.totalPaise,
        status: initialStatus,
        notes: input.notes?.trim() || null,
        createdBy: ctx.userId,
        approvedBy: initialStatus === 'issued' ? ctx.userId : null,
        approvedAt: initialStatus === 'issued' ? new Date() : null,
      })
      .returning();

    await tx.insert(invoiceLineItems).values(
      computed.lineItems.map((li) => ({
        invoiceId: inserted.id,
        description: li.description,
        itemType: li.itemType,
        quantity: li.quantity,
        unitPricePaise: li.unitPricePaise,
        amountPaise: li.amountPaise,
      })),
    );

    if (initialStatus === 'issued') {
      await notifyClientUsers(tx, input.clientId, {
        type: 'invoice_issued',
        title: `New Invoice ${inserted.invoiceNo}`,
        body: `Invoice ${inserted.invoiceNo} for INR ${(inserted.totalPaise / 100).toFixed(2)} is due on ${inserted.dueDate}.`,
      });
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: initialStatus === 'issued' ? 'invoice.created' : 'invoice.proposed',
      entityType: 'invoice',
      entityId: inserted.id,
      afterJson: {
        invoiceNo: inserted.invoiceNo,
        clientId: inserted.clientId,
        totalPaise: inserted.totalPaise,
        status: inserted.status,
      },
    });

    return inserted.id;
  });

  return getInvoiceById(db, ctx, createdId);
}

export async function reviewInvoiceApproval(
  db: AppDatabase,
  ctx: AuthContext,
  invoiceId: string,
  input: { decision: 'approve' | 'reject'; reason?: string | null },
): Promise<InvoiceWithItems> {
  requireOwnerApproval(ctx);

  const [existing] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
  }
  if (existing.status !== 'pending_owner_approval' && existing.status !== 'draft') {
    throw new AppError(409, 'CONFLICT', 'Invoice is not awaiting approval or in draft status');
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    if (input.decision === 'approve') {
      await tx
        .update(invoices)
        .set({
          status: 'issued',
          approvedBy: ctx.userId,
          approvedAt: now,
          updatedAt: now,
        })
        .where(eq(invoices.id, invoiceId));

      await notifyClientUsers(tx, existing.clientId, {
        type: 'invoice_issued',
        title: `New Invoice ${existing.invoiceNo}`,
        body: `Invoice ${existing.invoiceNo} for INR ${(existing.totalPaise / 100).toFixed(2)} is due on ${existing.dueDate}.`,
      });

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'invoice.approved',
        entityType: 'invoice',
        entityId: invoiceId,
        beforeJson: { status: existing.status },
        afterJson: { status: 'issued' },
      });
    } else {
      await tx
        .update(invoices)
        .set({
          status: 'cancelled',
          outstandingPaise: 0,
          cancelledReason: input.reason?.trim() || 'Rejected by Owner',
          cancelledBy: ctx.userId,
          cancelledAt: now,
          updatedAt: now,
        })
        .where(eq(invoices.id, invoiceId));

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'invoice.rejected',
        entityType: 'invoice',
        entityId: invoiceId,
        beforeJson: { status: existing.status },
        afterJson: { status: 'cancelled', reason: input.reason?.trim() || null },
      });
    }
  });

  return getInvoiceById(db, ctx, invoiceId);
}

export async function cancelInvoice(
  db: AppDatabase,
  ctx: AuthContext,
  invoiceId: string,
  reason: string,
): Promise<InvoiceWithItems> {
  requireOwnerApproval(ctx);

  const [existing] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
  }
  if (existing.status === 'cancelled') {
    throw new AppError(409, 'CONFLICT', 'Invoice is already cancelled');
  }
  if (existing.paidPaise > 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Cannot cancel an invoice with recorded payments. Issue a refund or credit note instead.',
    );
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    await tx
      .update(invoices)
      .set({
        status: 'cancelled',
        outstandingPaise: 0,
        cancelledReason: reason.trim(),
        cancelledBy: ctx.userId,
        cancelledAt: now,
        updatedAt: now,
      })
      .where(eq(invoices.id, invoiceId));

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'invoice.cancelled',
      entityType: 'invoice',
      entityId: invoiceId,
      beforeJson: { status: existing.status, outstandingPaise: existing.outstandingPaise },
      afterJson: { status: 'cancelled', reason: reason.trim() },
    });
  });

  return getInvoiceById(db, ctx, invoiceId);
}

export async function applyPaymentAllocationTx(
  tx: DbExecutor,
  params: {
    actorUserId: string;
    clientId: string;
    invoiceId?: string | null;
    amountPaise: number;
    paidAt: string;
    mode: PaymentMode;
    reference?: string | null;
    proofStorageKey?: string | null;
    proofFilename?: string | null;
    proofMimeType?: string | null;
    notes?: string | null;
  },
): Promise<{ paymentId: string; invoiceNo: string | null; isFullyPaid: boolean }> {
  if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Payment amount must be greater than zero');
  }

  const normalizedRef = params.reference?.trim() || null;
  let targetInvoiceNo: string | null = null;
  let isFullyPaid = false;

  if (params.invoiceId) {
    const [lockedInvoice] = await tx
      .select()
      .from(invoices)
      .where(eq(invoices.id, params.invoiceId))
      .for('update');

    if (!lockedInvoice) {
      throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
    }
    if (lockedInvoice.clientId !== params.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Invoice does not belong to this client');
    }
    if (lockedInvoice.status !== 'issued' && lockedInvoice.status !== 'partially_paid') {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        `Payments can only be recorded on issued or partially paid invoices (current status: ${lockedInvoice.status})`,
      );
    }
    if (params.amountPaise > lockedInvoice.outstandingPaise) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Payment amount exceeds the remaining invoice balance',
      );
    }

    const nextPaidPaise = lockedInvoice.paidPaise + params.amountPaise;
    const nextBalance = computeInvoiceBalanceAndStatus({
      totalPaise: lockedInvoice.totalPaise,
      paidPaise: nextPaidPaise,
      creditedPaise: lockedInvoice.creditedPaise,
    });

    await tx
      .update(invoices)
      .set({
        paidPaise: nextPaidPaise,
        outstandingPaise: nextBalance.outstandingPaise,
        status: nextBalance.status,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, lockedInvoice.id));

    if (nextBalance.status === 'paid') {
      isFullyPaid = true;
      await tx
        .update(reminderDispatches)
        .set({
          status: 'cancelled',
          errorMessage: 'Automatically cancelled because invoice is paid in full',
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(reminderDispatches.invoiceId, lockedInvoice.id),
            eq(reminderDispatches.status, 'draft'),
          ),
        );
    }

    targetInvoiceNo = lockedInvoice.invoiceNo;
  }

  const [inserted] = await tx
    .insert(payments)
    .values({
      clientId: params.clientId,
      invoiceId: params.invoiceId || null,
      amountPaise: params.amountPaise,
      paidAt: params.paidAt,
      mode: params.mode,
      reference: normalizedRef,
      proofStorageKey: params.proofStorageKey || null,
      proofFilename: params.proofFilename || null,
      proofMimeType: params.proofMimeType || null,
      status: 'recorded',
      notes: params.notes?.trim() || null,
      recordedBy: params.actorUserId,
    })
    .returning();

  await notifyClientUsers(tx, params.clientId, {
    type: 'payment_confirmed',
    title: 'Payment Recorded',
    body: `Payment of INR ${(inserted.amountPaise / 100).toFixed(2)} via ${inserted.mode.toUpperCase()}${targetInvoiceNo ? ` for ${targetInvoiceNo}` : ''} has been confirmed.`,
  });

  await recordAuditLog(tx, {
    actorUserId: params.actorUserId,
    action: 'payment.recorded',
    entityType: 'payment',
    entityId: inserted.id,
    afterJson: {
      clientId: inserted.clientId,
      invoiceId: inserted.invoiceId,
      amountPaise: inserted.amountPaise,
      mode: inserted.mode,
      reference: inserted.reference,
    },
  });

  return { paymentId: inserted.id, invoiceNo: targetInvoiceNo, isFullyPaid };
}

export async function recordPayment(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    invoiceId?: string | null;
    amountPaise: number;
    paidAt: string;
    mode: PaymentMode;
    reference?: string | null;
    proofStorageKey?: string | null;
    proofFilename?: string | null;
    proofMimeType?: string | null;
    notes?: string | null;
  },
): Promise<PaymentRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, input.clientId);

  if (!Number.isInteger(input.amountPaise) || input.amountPaise <= 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Payment amount must be greater than zero');
  }

  try {
    const allocation = await db.transaction(async (tx) => {
      return applyPaymentAllocationTx(tx, {
        actorUserId: ctx.userId,
        ...input,
      });
    });

    await handlePaymentSettlementSideEffects(db, {
      clientId: input.clientId,
      invoiceId: input.invoiceId ?? null,
      invoiceNo: allocation.invoiceNo,
      paymentId: allocation.paymentId,
      amountPaise: input.amountPaise,
      mode: input.mode,
      reference: input.reference ?? null,
      isFullyPaid: allocation.isFullyPaid,
    });

    return getPaymentById(db, ctx, allocation.paymentId);
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new AppError(
        409,
        'CONFLICT',
        'A payment with this payment mode and reference/UTR already exists',
      );
    }
    throw err;
  }
}

export async function listPayments(
  db: AppDatabase,
  ctx: AuthContext,
  params: { clientId?: string; invoiceId?: string } = {},
): Promise<PaymentRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const conditions = [];
  if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(payments.clientId, assigned));
  }
  if (params.clientId) conditions.push(eq(payments.clientId, params.clientId));
  if (params.invoiceId) conditions.push(eq(payments.invoiceId, params.invoiceId));

  const rows = await db
    .select({
      payment: payments,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(payments)
    .innerJoin(clients, eq(payments.clientId, clients.id))
    .leftJoin(invoices, eq(payments.invoiceId, invoices.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(payments.paidAt), desc(payments.createdAt));

  return rows.map((r) => ({
    ...r.payment,
    clientName: r.clientName,
    invoiceNo: r.invoiceNo,
  }));
}

/**
 * Fetches recorded payments linked to a specific invoice. Callers MUST authorize access
 * to `invoiceId` first via `getInvoiceById` or tokenized link validation.
 */
export async function listRecordedPaymentsByInvoiceId(
  db: AppDatabase,
  invoiceId: string,
): Promise<
  Array<{
    paidAt: string;
    mode: string;
    reference: string | null;
    amountPaise: number;
  }>
> {
  const rows = await db
    .select({
      paidAt: payments.paidAt,
      mode: payments.mode,
      reference: payments.reference,
      amountPaise: payments.amountPaise,
    })
    .from(payments)
    .where(and(eq(payments.invoiceId, invoiceId), eq(payments.status, 'recorded')))
    .orderBy(desc(payments.paidAt), desc(payments.createdAt));

  return rows;
}

export async function getPaymentById(
  db: AppDatabase,
  ctx: AuthContext,
  paymentId: string,
): Promise<PaymentRecord> {
  const [row] = await db
    .select({
      payment: payments,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(payments)
    .innerJoin(clients, eq(payments.clientId, clients.id))
    .leftJoin(invoices, eq(payments.invoiceId, invoices.id))
    .where(eq(payments.id, paymentId))
    .limit(1);

  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Payment not found');
  }

  await assertScopedClientAccess(db, ctx, row.payment.clientId);
  return {
    ...row.payment,
    clientName: row.clientName,
    invoiceNo: row.invoiceNo,
  };
}

async function applyApprovedCreditNote(
  tx: DbExecutor,
  actorUserId: string,
  entry: typeof creditNotesRefunds.$inferSelect,
): Promise<void> {
  if (entry.invoiceId && (entry.entryType === 'credit_note' || entry.entryType === 'adjustment')) {
    const [lockedInvoice] = await tx
      .select()
      .from(invoices)
      .where(eq(invoices.id, entry.invoiceId))
      .for('update');

    if (!lockedInvoice) {
      throw new AppError(404, 'NOT_FOUND', 'Linked invoice not found');
    }
    if (entry.amountPaise > lockedInvoice.outstandingPaise) {
      throw new AppError(
        422,
        'VALIDATION_ERROR',
        'Credit note amount exceeds remaining invoice balance',
      );
    }

    const nextCredited = lockedInvoice.creditedPaise + entry.amountPaise;
    const nextBalance = computeInvoiceBalanceAndStatus({
      totalPaise: lockedInvoice.totalPaise,
      paidPaise: lockedInvoice.paidPaise,
      creditedPaise: nextCredited,
    });

    await tx
      .update(invoices)
      .set({
        creditedPaise: nextCredited,
        outstandingPaise: nextBalance.outstandingPaise,
        status: nextBalance.status,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, lockedInvoice.id));
  }

  if (entry.entryType === 'refund' && entry.paymentId) {
    const [lockedPayment] = await tx
      .select()
      .from(payments)
      .where(eq(payments.id, entry.paymentId))
      .for('update');

    if (!lockedPayment) {
      throw new AppError(404, 'NOT_FOUND', 'Linked payment not found');
    }
    if (entry.amountPaise > lockedPayment.amountPaise) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Refund amount exceeds payment amount');
    }

    await tx
      .update(payments)
      .set({ status: 'refunded', updatedAt: new Date() })
      .where(eq(payments.id, lockedPayment.id));

    if (lockedPayment.invoiceId) {
      const [lockedInv] = await tx
        .select()
        .from(invoices)
        .where(eq(invoices.id, lockedPayment.invoiceId))
        .for('update');
      if (lockedInv) {
        const nextPaid = Math.max(0, lockedInv.paidPaise - entry.amountPaise);
        const nextBalance = computeInvoiceBalanceAndStatus({
          totalPaise: lockedInv.totalPaise,
          paidPaise: nextPaid,
          creditedPaise: lockedInv.creditedPaise,
        });
        await tx
          .update(invoices)
          .set({
            paidPaise: nextPaid,
            outstandingPaise: nextBalance.outstandingPaise,
            status: nextPaid === 0 && lockedInv.creditedPaise === 0 ? 'refunded' : nextBalance.status,
            updatedAt: new Date(),
          })
          .where(eq(invoices.id, lockedInv.id));
      }
    }
  }

  await recordAuditLog(tx, {
    actorUserId,
    action: 'credit_note.approved',
    entityType: 'credit_note',
    entityId: entry.id,
    afterJson: {
      entryType: entry.entryType,
      amountPaise: entry.amountPaise,
      invoiceId: entry.invoiceId,
      paymentId: entry.paymentId,
    },
  });
}

export async function createCreditNoteOrRefund(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    invoiceId?: string | null;
    paymentId?: string | null;
    entryType: CreditNoteEntryType;
    amountPaise: number;
    reason: string;
  },
): Promise<CreditNoteRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, input.clientId);

  if (input.invoiceId) {
    const [inv] = await db
      .select({ id: invoices.id, clientId: invoices.clientId })
      .from(invoices)
      .where(eq(invoices.id, input.invoiceId))
      .limit(1);
    if (!inv) throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
    if (inv.clientId !== input.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Invoice does not belong to this client');
    }
  }

  if (input.paymentId) {
    const [pay] = await db
      .select({ id: payments.id, clientId: payments.clientId })
      .from(payments)
      .where(eq(payments.id, input.paymentId))
      .limit(1);
    if (!pay) throw new AppError(404, 'NOT_FOUND', 'Payment not found');
    if (pay.clientId !== input.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Payment does not belong to this client');
    }
  }

  const isOwner = ctx.role === 'super_admin';

  const rowId = await db.transaction(async (tx) => {
    const now = new Date();
    const [inserted] = await tx
      .insert(creditNotesRefunds)
      .values({
        clientId: input.clientId,
        invoiceId: input.invoiceId || null,
        paymentId: input.paymentId || null,
        entryType: input.entryType,
        amountPaise: input.amountPaise,
        reason: input.reason.trim(),
        approvalStatus: isOwner ? 'approved' : 'pending_owner_approval',
        requestedBy: ctx.userId,
        approvedBy: isOwner ? ctx.userId : null,
        approvedAt: isOwner ? now : null,
      })
      .returning();

    if (isOwner) {
      await applyApprovedCreditNote(tx, ctx.userId, inserted);
    } else {
      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'credit_note.proposed',
        entityType: 'credit_note',
        entityId: inserted.id,
        afterJson: {
          entryType: inserted.entryType,
          amountPaise: inserted.amountPaise,
          reason: inserted.reason,
        },
      });
    }

    return inserted.id;
  });

  const [created] = await db
    .select({
      note: creditNotesRefunds,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(creditNotesRefunds)
    .innerJoin(clients, eq(creditNotesRefunds.clientId, clients.id))
    .leftJoin(invoices, eq(creditNotesRefunds.invoiceId, invoices.id))
    .where(eq(creditNotesRefunds.id, rowId))
    .limit(1);

  return {
    ...created.note,
    clientName: created.clientName,
    invoiceNo: created.invoiceNo,
  };
}

export async function reviewCreditNoteApproval(
  db: AppDatabase,
  ctx: AuthContext,
  creditNoteId: string,
  input: { decision: 'approve' | 'reject' },
): Promise<CreditNoteRecord> {
  requireOwnerApproval(ctx);

  const [existing] = await db
    .select()
    .from(creditNotesRefunds)
    .where(eq(creditNotesRefunds.id, creditNoteId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Credit note / refund entry not found');
  }
  if (existing.approvalStatus !== 'pending_owner_approval') {
    throw new AppError(409, 'CONFLICT', 'This adjustment has already been reviewed');
  }

  await db.transaction(async (tx) => {
    const now = new Date();
    const nextStatus = input.decision === 'approve' ? 'approved' : 'rejected';

    await tx
      .update(creditNotesRefunds)
      .set({
        approvalStatus: nextStatus,
        approvedBy: ctx.userId,
        approvedAt: now,
      })
      .where(eq(creditNotesRefunds.id, creditNoteId));

    if (input.decision === 'approve') {
      await applyApprovedCreditNote(tx, ctx.userId, existing);
    } else {
      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'credit_note.rejected',
        entityType: 'credit_note',
        entityId: creditNoteId,
      });
    }
  });

  const [updated] = await db
    .select({
      note: creditNotesRefunds,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(creditNotesRefunds)
    .innerJoin(clients, eq(creditNotesRefunds.clientId, clients.id))
    .leftJoin(invoices, eq(creditNotesRefunds.invoiceId, invoices.id))
    .where(eq(creditNotesRefunds.id, creditNoteId))
    .limit(1);

  return {
    ...updated.note,
    clientName: updated.clientName,
    invoiceNo: updated.invoiceNo,
  };
}

export async function listCreditNotes(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<CreditNoteRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const assigned = ctx.role === 'super_admin' ? null : await listAssignedClientIds(db, ctx.userId);
  if (assigned && assigned.length === 0) return [];

  const rows = await db
    .select({
      note: creditNotesRefunds,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(creditNotesRefunds)
    .innerJoin(clients, eq(creditNotesRefunds.clientId, clients.id))
    .leftJoin(invoices, eq(creditNotesRefunds.invoiceId, invoices.id))
    .where(assigned ? inArray(creditNotesRefunds.clientId, assigned) : undefined)
    .orderBy(desc(creditNotesRefunds.createdAt));

  return rows.map((r) => ({
    ...r.note,
    clientName: r.clientName,
    invoiceNo: r.invoiceNo,
  }));
}

export async function getAgingReport(
  db: AppDatabase,
  ctx: AuthContext,
  asOfIstDate = getIstTodayIso(),
): Promise<AgingReport> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const conditions = [inArray(invoices.status, ['issued', 'partially_paid'])];
  if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) {
      return {
        asOfIstDate,
        totalOutstandingPaise: 0,
        buckets: [
          { bucket: 'not_due', label: 'Not Due', invoiceCount: 0, outstandingPaise: 0 },
          { bucket: 'days_1_30', label: '1–30 Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
          { bucket: 'days_31_60', label: '31–60 Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
          { bucket: 'days_60_plus', label: '60+ Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
        ],
        invoices: [],
      };
    }
    conditions.push(inArray(invoices.clientId, assigned));
  }

  const rows = await db
    .select({
      id: invoices.id,
      invoiceNo: invoices.invoiceNo,
      clientId: invoices.clientId,
      clientName: clients.businessName,
      dueDate: invoices.dueDate,
      totalPaise: invoices.totalPaise,
      outstandingPaise: invoices.outstandingPaise,
      status: invoices.status,
    })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .where(and(...conditions))
    .orderBy(invoices.dueDate);

  const bucketMeta: Record<AgingBucketKey, { label: string; count: number; amount: number }> = {
    not_due: { label: 'Not Due', count: 0, amount: 0 },
    days_1_30: { label: '1–30 Days Overdue', count: 0, amount: 0 },
    days_31_60: { label: '31–60 Days Overdue', count: 0, amount: 0 },
    days_60_plus: { label: '60+ Days Overdue', count: 0, amount: 0 },
  };

  let totalOutstandingPaise = 0;
  const detailed = rows
    .filter((r) => r.outstandingPaise > 0)
    .map((r) => {
      const { bucket, daysOverdue } = classifyAgingBucket(r.dueDate, asOfIstDate);
      bucketMeta[bucket].count += 1;
      bucketMeta[bucket].amount += r.outstandingPaise;
      totalOutstandingPaise += r.outstandingPaise;
      return {
        ...r,
        daysOverdue,
        bucket,
      };
    });

  return {
    asOfIstDate,
    totalOutstandingPaise,
    buckets: (Object.keys(bucketMeta) as AgingBucketKey[]).map((key) => ({
      bucket: key,
      label: bucketMeta[key].label,
      invoiceCount: bucketMeta[key].count,
      outstandingPaise: bucketMeta[key].amount,
    })),
    invoices: detailed,
  };
}

export async function getBillingSummary(
  db: AppDatabase,
  ctx: AuthContext,
  range: { fromDate?: string; toDate?: string } = {},
): Promise<BillingSummaryMetrics> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const assigned = ctx.role === 'super_admin' ? null : await listAssignedClientIds(db, ctx.userId);
  if (assigned && assigned.length === 0) {
    return {
      billedPaise: 0,
      collectedPaise: 0,
      outstandingPaise: 0,
      adBudgetIncludedPaise: 0,
      reimbursableBilledPaise: 0,
      refundedPaise: 0,
    };
  }

  const invConditions = [inArray(invoices.status, ['issued', 'partially_paid', 'paid', 'refunded'])];
  if (assigned) invConditions.push(inArray(invoices.clientId, assigned));
  if (range.fromDate) invConditions.push(gte(invoices.issueDate, range.fromDate));
  if (range.toDate) invConditions.push(lte(invoices.issueDate, range.toDate));

  const [invStats] = await db
    .select({
      billedPaise: sql<number>`coalesce(sum(${invoices.totalPaise}), 0)::bigint`,
      outstandingPaise: sql<number>`coalesce(sum(${invoices.outstandingPaise}), 0)::bigint`,
      adBudgetIncludedPaise: sql<number>`coalesce(sum(${invoices.includedAdBudgetPaise}), 0)::bigint`,
    })
    .from(invoices)
    .where(and(...invConditions));

  const [reimbStats] = await db
    .select({
      reimbursableBilledPaise: sql<number>`coalesce(sum(${invoiceLineItems.amountPaise}), 0)::bigint`,
    })
    .from(invoiceLineItems)
    .innerJoin(invoices, eq(invoiceLineItems.invoiceId, invoices.id))
    .where(and(...invConditions, eq(invoiceLineItems.itemType, 'reimbursement')));

  const payConditions = [eq(payments.status, 'recorded')];
  if (assigned) payConditions.push(inArray(payments.clientId, assigned));
  if (range.fromDate) payConditions.push(gte(payments.paidAt, range.fromDate));
  if (range.toDate) payConditions.push(lte(payments.paidAt, range.toDate));

  const [payStats] = await db
    .select({
      collectedPaise: sql<number>`coalesce(sum(${payments.amountPaise}), 0)::bigint`,
    })
    .from(payments)
    .where(and(...payConditions));

  const refundConditions = [
    eq(creditNotesRefunds.approvalStatus, 'approved'),
    eq(creditNotesRefunds.entryType, 'refund'),
  ];
  if (assigned) refundConditions.push(inArray(creditNotesRefunds.clientId, assigned));

  const [refundStats] = await db
    .select({
      refundedPaise: sql<number>`coalesce(sum(${creditNotesRefunds.amountPaise}), 0)::bigint`,
    })
    .from(creditNotesRefunds)
    .where(and(...refundConditions));

  return {
    billedPaise: Number(invStats.billedPaise),
    collectedPaise: Number(payStats.collectedPaise),
    outstandingPaise: Number(invStats.outstandingPaise),
    adBudgetIncludedPaise: Number(invStats.adBudgetIncludedPaise),
    reimbursableBilledPaise: Number(reimbStats.reimbursableBilledPaise),
    refundedPaise: Number(refundStats.refundedPaise),
  };
}

export async function getClientBillingOverview(
  db: AppDatabase,
  ctx: AuthContext,
  clientId: string,
): Promise<ClientBillingOverview> {
  await assertScopedClientAccess(db, ctx, clientId);

  const invoiceRows = await db
    .select({ invoice: invoices, clientName: clients.businessName })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .where(
      ctx.role === 'client'
        ? and(
            eq(invoices.clientId, clientId),
            ne(invoices.status, 'draft'),
            ne(invoices.status, 'pending_owner_approval'),
          )
        : eq(invoices.clientId, clientId),
    )
    .orderBy(desc(invoices.issueDate), desc(invoices.createdAt));

  const hydratedInvoices = await hydrateInvoices(db, invoiceRows);

  const paymentRows = await db
    .select({
      payment: payments,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(payments)
    .innerJoin(clients, eq(payments.clientId, clients.id))
    .leftJoin(invoices, eq(payments.invoiceId, invoices.id))
    .where(eq(payments.clientId, clientId))
    .orderBy(desc(payments.paidAt), desc(payments.createdAt));

  const creditNoteRows = await db
    .select({
      note: creditNotesRefunds,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(creditNotesRefunds)
    .innerJoin(clients, eq(creditNotesRefunds.clientId, clients.id))
    .leftJoin(invoices, eq(creditNotesRefunds.invoiceId, invoices.id))
    .where(
      ctx.role === 'client'
        ? and(
            eq(creditNotesRefunds.clientId, clientId),
            eq(creditNotesRefunds.approvalStatus, 'approved'),
          )
        : eq(creditNotesRefunds.clientId, clientId),
    )
    .orderBy(desc(creditNotesRefunds.createdAt));

  const activeInvoices = hydratedInvoices.filter((i) => i.status !== 'cancelled');
  const totalBilledPaise = activeInvoices.reduce((sum, i) => sum + i.totalPaise, 0);
  const totalPaidPaise = paymentRows
    .filter((p) => p.payment.status === 'recorded')
    .reduce((sum, p) => sum + p.payment.amountPaise, 0);
  const totalCreditedPaise = activeInvoices.reduce((sum, i) => sum + i.creditedPaise, 0);
  const outstandingPaise = activeInvoices.reduce((sum, i) => sum + i.outstandingPaise, 0);

  const unpaidDueDates = activeInvoices
    .filter((i) => i.outstandingPaise > 0)
    .map((i) => i.dueDate)
    .sort();

  return {
    invoices: hydratedInvoices,
    payments: paymentRows.map((r) => ({
      ...r.payment,
      clientName: r.clientName,
      invoiceNo: r.invoiceNo,
    })),
    creditNotes: creditNoteRows.map((r) => ({
      ...r.note,
      clientName: r.clientName,
      invoiceNo: r.invoiceNo,
    })),
    totalBilledPaise,
    totalPaidPaise,
    totalCreditedPaise,
    outstandingPaise,
    nextDueDate: unpaidDueDates[0] ?? null,
  };
}

export async function getClientBillingPortalView(db: AppDatabase, ctx: AuthContext) {
  assertHasRole(ctx, ['client']);
  if (!ctx.clientId) {
    throw new AppError(403, 'FORBIDDEN', 'Client account is not bound to a client record');
  }

  const [overview, clientNotifications] = await Promise.all([
    getClientBillingOverview(db, ctx, ctx.clientId),
    db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, ctx.userId))
      .orderBy(desc(notifications.createdAt))
      .limit(20),
  ]);

  return {
    ...overview,
    notifications: clientNotifications,
  };
}

export async function markClientNotificationsRead(db: AppDatabase, ctx: AuthContext): Promise<void> {
  assertHasRole(ctx, ['client']);
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, ctx.userId), isNull(notifications.readAt)));
}

export async function updateInvoiceReminderSettings(
  db: AppDatabase,
  ctx: AuthContext,
  invoiceId: string,
  patch: {
    autoRemindersPaused?: boolean;
    remindersPausedUntil?: string | null;
    remindersPauseReason?: string | null;
  },
): Promise<InvoiceWithItems> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db.select().from(invoices).where(eq(invoices.id, invoiceId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
  }
  await assertScopedClientAccess(db, ctx, existing.clientId);

  await db.transaction(async (tx) => {
    await tx
      .update(invoices)
      .set({
        autoRemindersPaused:
          patch.autoRemindersPaused !== undefined
            ? patch.autoRemindersPaused
            : existing.autoRemindersPaused,
        remindersPausedUntil:
          patch.remindersPausedUntil !== undefined
            ? patch.remindersPausedUntil || null
            : existing.remindersPausedUntil,
        remindersPauseReason:
          patch.remindersPauseReason !== undefined
            ? patch.remindersPauseReason?.trim() || null
            : existing.remindersPauseReason,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, invoiceId));

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'invoice.reminder_settings_updated',
      entityType: 'invoice',
      entityId: invoiceId,
      afterJson: patch,
    });
  });

  return getInvoiceById(db, ctx, invoiceId);
}

export interface ClientBillingSnapshot {
  activePackageName: string | null;
  activeContractValuePaise: number;
  totalBilledPaise: number;
  totalPaidPaise: number;
  outstandingPaise: number;
}

/**
 * Aggregates per-client active monthly package fee, billed, paid, and unpaid totals
 * in three grouped queries for finance-authorized staff.
 */
export async function getClientBillingSnapshotsMap(
  db: DbExecutor,
  clientIds: readonly string[],
): Promise<Map<string, ClientBillingSnapshot>> {
  const uniqueIds = Array.from(new Set(clientIds.filter(Boolean)));
  const result = new Map<string, ClientBillingSnapshot>();
  if (uniqueIds.length === 0) return result;

  for (const id of uniqueIds) {
    result.set(id, {
      activePackageName: null,
      activeContractValuePaise: 0,
      totalBilledPaise: 0,
      totalPaidPaise: 0,
      outstandingPaise: 0,
    });
  }

  const [contractRows, invoiceRows, paymentRows] = await Promise.all([
    db
      .select({
        clientId: clientContracts.clientId,
        packageName: clientContracts.packageName,
        netPricePaise: clientContracts.netPricePaise,
      })
      .from(clientContracts)
      .where(
        and(
          inArray(clientContracts.clientId, uniqueIds),
          eq(clientContracts.approvalStatus, 'approved'),
          eq(clientContracts.lifecycleStatus, 'active'),
        ),
      ),
    db
      .select({
        clientId: invoices.clientId,
        billedPaise: sql<number>`coalesce(sum(${invoices.totalPaise}), 0)::bigint`,
        outstandingPaise: sql<number>`coalesce(sum(${invoices.outstandingPaise}), 0)::bigint`,
      })
      .from(invoices)
      .where(
        and(
          inArray(invoices.clientId, uniqueIds),
          inArray(invoices.status, ['issued', 'partially_paid', 'paid', 'refunded']),
        ),
      )
      .groupBy(invoices.clientId),
    db
      .select({
        clientId: payments.clientId,
        paidPaise: sql<number>`coalesce(sum(${payments.amountPaise}), 0)::bigint`,
      })
      .from(payments)
      .where(and(inArray(payments.clientId, uniqueIds), eq(payments.status, 'recorded')))
      .groupBy(payments.clientId),
  ]);

  for (const row of contractRows) {
    const snap = result.get(row.clientId);
    if (!snap) continue;
    snap.activePackageName = snap.activePackageName
      ? `${snap.activePackageName} + ${row.packageName}`
      : row.packageName;
    snap.activeContractValuePaise += row.netPricePaise;
  }

  for (const row of invoiceRows) {
    const snap = result.get(row.clientId);
    if (!snap) continue;
    snap.totalBilledPaise = Number(row.billedPaise);
    snap.outstandingPaise = Number(row.outstandingPaise);
  }

  for (const row of paymentRows) {
    const snap = result.get(row.clientId);
    if (!snap) continue;
    snap.totalPaidPaise = Number(row.paidPaise);
  }

  return result;
}

export async function attachClientBillingSnapshots<T extends { id: string }>(
  db: DbExecutor,
  ctx: AuthContext,
  rows: readonly T[],
): Promise<Array<T & Partial<ClientBillingSnapshot>>> {
  if (rows.length === 0) return [];
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    return rows.map((row) => ({ ...row }));
  }

  const map = await getClientBillingSnapshotsMap(
    db,
    rows.map((r) => r.id),
  );
  return rows.map((row) => {
    const snap = map.get(row.id);
    return {
      ...row,
      activePackageName: snap?.activePackageName ?? null,
      activeContractValuePaise: snap?.activeContractValuePaise ?? 0,
      totalBilledPaise: snap?.totalBilledPaise ?? 0,
      totalPaidPaise: snap?.totalPaidPaise ?? 0,
      outstandingPaise: snap?.outstandingPaise ?? 0,
    };
  });
}
