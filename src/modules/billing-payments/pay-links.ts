import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  clients,
  gatewayOrders,
  invoiceLineItems,
  invoicePaymentLinks,
  invoiceProofSubmissions,
  invoices,
  notifications,
  users,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { getAppBaseUrl, getPaymentGatewayEnv } from '@/lib/env';
import { formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { recordAuditLog } from '@/modules/identity-access/audit';
import { hashToken } from '@/modules/identity-access/crypto';
import { assertClientAccess, assertHasRole } from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import {
  authorizeOrderCapture,
  createProviderGatewayOrder,
  signSandboxPayload,
} from '@/modules/payment-gateway/provider';
import {
  resolveClientOwnerAndManagerUserIds,
  resolveClientPortalUserIds,
  sendWebPushToUsers,
} from '@/modules/support-notifications/push';
import { generateInvoicePdf } from './pdf';
import { applyPaymentAllocationTx, listRecordedPaymentsByInvoiceId } from './service';
import { handlePaymentSettlementSideEffects } from './settlement-effects';
import type { InvoiceProofSubmissionRecord, InvoiceStatus } from './types';

export interface PublicInvoicePreview {
  invoiceId: string;
  invoiceNo: string;
  issueDate: string;
  dueDate: string;
  status: InvoiceStatus;
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  paidPaise: number;
  creditedPaise: number;
  outstandingPaise: number;
  businessName: string;
  contactName: string;
  lineItems: {
    id: string;
    description: string;
    quantity: number;
    unitPricePaise: number;
    amountPaise: number;
  }[];
  pendingProofCount: number;
  latestProofStatus: string | null;
  gatewayProvider: 'cashfree' | 'sandbox';
}

async function resolvePublicContextByToken(db: AppDatabase, rawToken: string) {
  const clean = rawToken.trim();
  if (!clean || clean.length < 16) {
    throw new AppError(404, 'NOT_FOUND', 'Payment link is invalid or expired');
  }

  const tokenHash = hashToken(clean);
  const [linkRow] = await db
    .select()
    .from(invoicePaymentLinks)
    .where(and(eq(invoicePaymentLinks.tokenHash, tokenHash), isNull(invoicePaymentLinks.revokedAt)))
    .limit(1);

  if (!linkRow) {
    throw new AppError(404, 'NOT_FOUND', 'Payment link is invalid or expired');
  }

  const [[invRow], [clientRow]] = await Promise.all([
    db.select().from(invoices).where(eq(invoices.id, linkRow.invoiceId)).limit(1),
    db.select().from(clients).where(eq(clients.id, linkRow.clientId)).limit(1),
  ]);

  if (!invRow || !clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Invoice record unavailable');
  }

  return { linkRow, invRow, clientRow };
}

async function resolvePublicActorUserId(
  db: DbExecutor,
  clientId: string,
  fallbackStaffUserId: string,
): Promise<string> {
  const [clientUser] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.clientId, clientId), eq(users.role, 'client'), eq(users.status, 'active')))
    .limit(1);
  return clientUser?.id ?? fallbackStaffUserId;
}

export async function getPublicInvoicePreviewByToken(
  db: AppDatabase,
  rawToken: string,
): Promise<PublicInvoicePreview> {
  const { linkRow, invRow, clientRow } = await resolvePublicContextByToken(db, rawToken);

  if (invRow.status === 'draft' || invRow.status === 'pending_owner_approval') {
    throw new AppError(403, 'FORBIDDEN', 'This invoice is not yet finalized for payment');
  }

  const [itemRows, proofRows] = await Promise.all([
    db
      .select()
      .from(invoiceLineItems)
      .where(eq(invoiceLineItems.invoiceId, invRow.id)),
    db
      .select({ status: invoiceProofSubmissions.status })
      .from(invoiceProofSubmissions)
      .where(eq(invoiceProofSubmissions.invoiceId, invRow.id))
      .orderBy(desc(invoiceProofSubmissions.createdAt)),
  ]);

  await db
    .update(invoicePaymentLinks)
    .set({ lastViewedAt: new Date() })
    .where(eq(invoicePaymentLinks.id, linkRow.id))
    .catch(() => {});

  const pendingProofCount = proofRows.filter((p) => p.status === 'pending_review').length;

  return {
    invoiceId: invRow.id,
    invoiceNo: invRow.invoiceNo,
    issueDate: invRow.issueDate,
    dueDate: invRow.dueDate,
    status: invRow.status,
    subtotalPaise: invRow.subtotalPaise,
    discountPaise: invRow.discountPaise,
    totalPaise: invRow.totalPaise,
    paidPaise: invRow.paidPaise,
    creditedPaise: invRow.creditedPaise,
    outstandingPaise: invRow.outstandingPaise,
    businessName: clientRow.businessName,
    contactName: clientRow.contactName,
    lineItems: itemRows.map((li) => ({
      id: li.id,
      description: li.description,
      quantity: li.quantity,
      unitPricePaise: li.unitPricePaise,
      amountPaise: li.amountPaise,
    })),
    pendingProofCount,
    latestProofStatus: proofRows[0]?.status ?? null,
    gatewayProvider: getPaymentGatewayEnv().provider,
  };
}

export async function generatePublicInvoicePdfByToken(
  db: AppDatabase,
  rawToken: string,
): Promise<{ filename: string; bytes: Uint8Array }> {
  const { invRow, clientRow } = await resolvePublicContextByToken(db, rawToken);
  if (invRow.status === 'draft' || invRow.status === 'pending_owner_approval') {
    throw new AppError(403, 'FORBIDDEN', 'Invoice is not yet issued');
  }

  const [itemRows, appliedPayments] = await Promise.all([
    db.select().from(invoiceLineItems).where(eq(invoiceLineItems.invoiceId, invRow.id)),
    listRecordedPaymentsByInvoiceId(db, invRow.id),
  ]);

  const bytes = await generateInvoicePdf({
    invoice: {
      ...invRow,
      clientName: clientRow.businessName,
      lineItems: itemRows,
    },
    clientName: clientRow.businessName,
    clientAddress: clientRow.billingAddress,
    clientPhone: clientRow.phone,
    appliedPayments,
  });

  return { filename: `${invRow.invoiceNo}.pdf`, bytes };
}

export async function createPublicGatewayOrderByToken(
  db: AppDatabase,
  rawToken: string,
  requestedAmountPaise?: number,
  appBaseUrl?: string,
) {
  const { invRow, clientRow } = await resolvePublicContextByToken(db, rawToken);
  if (invRow.status !== 'issued' && invRow.status !== 'partially_paid') {
    throw new AppError(409, 'CONFLICT', `Invoice is ${invRow.status} and does not require payment`);
  }

  const amountPaise = requestedAmountPaise ?? invRow.outstandingPaise;
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Payment amount must be positive');
  }
  if (amountPaise > invRow.outstandingPaise) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Requested payment exceeds remaining balance');
  }

  const actorUserId = await resolvePublicActorUserId(
    db,
    clientRow.id,
    invRow.approvedBy ?? invRow.createdBy,
  );

  const baseUrl = appBaseUrl || getAppBaseUrl();
  const providerOrder = await createProviderGatewayOrder({
    amountPaise,
    currency: 'INR',
    receiptRef: invRow.invoiceNo,
    customer: {
      id: clientRow.id,
      name: clientRow.contactName || clientRow.businessName,
      phone: clientRow.phone,
      email: clientRow.email,
    },
    returnUrl: `${baseUrl}/pay/${encodeURIComponent(rawToken)}?cf_order_id={order_id}`,
    notifyUrl: `${baseUrl}/api/payments/gateway/webhook`,
    tags: {
      invoiceId: invRow.id,
      invoiceNo: invRow.invoiceNo,
      clientId: clientRow.id,
      via: 'public_pay_link',
    },
  });

  const [order] = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(gatewayOrders)
      .values({
        clientId: clientRow.id,
        invoiceId: invRow.id,
        createdByUserId: actorUserId,
        provider: providerOrder.provider,
        providerOrderId: providerOrder.providerOrderId,
        amountPaise,
        currency: 'INR',
        status: 'created',
        checkoutUrl: providerOrder.checkoutUrl,
        paymentSessionId: providerOrder.paymentSessionId,
        receiptRef: invRow.invoiceNo,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: null,
      action: 'gateway_order.created_public_link',
      entityType: 'gateway_order',
      entityId: row.id,
      afterJson: {
        providerOrderId: row.providerOrderId,
        invoiceId: row.invoiceId,
        amountPaise: row.amountPaise,
      },
    });
    return [row];
  });

  return {
    orderId: order.id,
    provider: providerOrder.provider,
    environment: providerOrder.environment,
    appId: providerOrder.appId,
    providerOrderId: order.providerOrderId,
    paymentSessionId: providerOrder.paymentSessionId,
    amountPaise: order.amountPaise,
    currency: order.currency,
    invoiceNo: invRow.invoiceNo,
    businessName: clientRow.businessName,
    contactName: clientRow.contactName,
    email: clientRow.email,
    phone: clientRow.phone,
  };
}

export async function verifyPublicGatewayPaymentByToken(
  db: AppDatabase,
  rawToken: string,
  input: { orderId: string; paymentId?: string | null; signature?: string | null },
) {
  const { invRow } = await resolvePublicContextByToken(db, rawToken);
  const [orderRow] = await db
    .select()
    .from(gatewayOrders)
    .where(and(eq(gatewayOrders.providerOrderId, input.orderId), eq(gatewayOrders.invoiceId, invRow.id)))
    .limit(1);

  if (!orderRow) {
    throw new AppError(404, 'NOT_FOUND', 'Payment order not found for this invoice');
  }

  if (orderRow.status === 'captured' && orderRow.paymentId) {
    return { settled: true, alreadySettled: true, invoiceNo: invRow.invoiceNo };
  }

  const verifiedPaymentId = await authorizeOrderCapture(orderRow, input);

  const settled = await db.transaction(async (tx) => {
    const [lockedOrder] = await tx
      .select()
      .from(gatewayOrders)
      .where(eq(gatewayOrders.id, orderRow.id))
      .for('update');
    if (!lockedOrder) throw new AppError(404, 'NOT_FOUND', 'Order not found');
    if (lockedOrder.status === 'captured' && lockedOrder.paymentId) {
      return { alreadySettled: true, order: lockedOrder, invoiceNo: invRow.invoiceNo, isFullyPaid: false };
    }

    const actorUserId = await resolvePublicActorUserId(
      tx,
      lockedOrder.clientId,
      invRow.approvedBy ?? invRow.createdBy,
    );
    const allocation = await applyPaymentAllocationTx(tx, {
      actorUserId,
      clientId: lockedOrder.clientId,
      invoiceId: lockedOrder.invoiceId,
      amountPaise: lockedOrder.amountPaise,
      paidAt: getIstTodayIso(),
      mode: 'gateway',
      reference: verifiedPaymentId,
      notes: `1-Click Pay Link (${lockedOrder.provider} order ${lockedOrder.providerOrderId})`,
    });

    const now = new Date();
    const [updated] = await tx
      .update(gatewayOrders)
      .set({
        providerPaymentId: verifiedPaymentId,
        paymentId: allocation.paymentId,
        status: 'captured',
        paidAt: now,
        updatedAt: now,
      })
      .where(eq(gatewayOrders.id, lockedOrder.id))
      .returning();

    return {
      alreadySettled: false,
      order: updated,
      invoiceNo: allocation.invoiceNo,
      isFullyPaid: allocation.isFullyPaid,
    };
  });

  if (!settled.alreadySettled && settled.order.paymentId) {
    await handlePaymentSettlementSideEffects(db, {
      clientId: settled.order.clientId,
      invoiceId: settled.order.invoiceId,
      invoiceNo: settled.invoiceNo,
      paymentId: settled.order.paymentId,
      amountPaise: settled.order.amountPaise,
      mode: 'gateway',
      reference: settled.order.providerPaymentId,
      isFullyPaid: settled.isFullyPaid,
      notifyStaff: true,
    });
  }

  return { settled: true, alreadySettled: settled.alreadySettled, invoiceNo: settled.invoiceNo };
}

export async function completePublicSandboxPaymentByToken(
  db: AppDatabase,
  rawToken: string,
  orderId: string,
) {
  const { invRow } = await resolvePublicContextByToken(db, rawToken);
  const [orderRow] = await db
    .select()
    .from(gatewayOrders)
    .where(and(eq(gatewayOrders.providerOrderId, orderId), eq(gatewayOrders.invoiceId, invRow.id)))
    .limit(1);

  if (!orderRow) {
    throw new AppError(404, 'NOT_FOUND', 'Order not found');
  }
  if (orderRow.provider !== 'sandbox') {
    throw new AppError(403, 'FORBIDDEN', 'Sandbox completion is disabled for live Cashfree orders');
  }

  const env = getPaymentGatewayEnv();
  if (!env.secretKey) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Sandbox checkout secret unavailable');
  }

  const paymentId = orderRow.providerPaymentId ?? `sbx_pub_${crypto.randomBytes(10).toString('hex')}`;
  const signature = signSandboxPayload(orderRow.providerOrderId, paymentId, env.secretKey);
  return verifyPublicGatewayPaymentByToken(db, rawToken, {
    orderId: orderRow.providerOrderId,
    paymentId,
    signature,
  });
}

export async function submitPublicProofByToken(
  db: AppDatabase,
  rawToken: string,
  input: {
    amountPaise: number;
    mode: 'upi' | 'bank_transfer';
    reference: string;
    paidAt: string;
    proofStorageKey?: string | null;
    proofFilename?: string | null;
    proofMimeType?: string | null;
    notes?: string | null;
  },
): Promise<{ id: string; status: string; invoiceNo: string }> {
  const { invRow, clientRow } = await resolvePublicContextByToken(db, rawToken);
  if (invRow.status !== 'issued' && invRow.status !== 'partially_paid') {
    throw new AppError(409, 'CONFLICT', `Invoice is ${invRow.status} and no longer accepts proof`);
  }
  if (input.amountPaise > invRow.outstandingPaise) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Submitted amount exceeds remaining invoice balance');
  }

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(invoiceProofSubmissions)
      .values({
        invoiceId: invRow.id,
        clientId: clientRow.id,
        amountPaise: input.amountPaise,
        mode: input.mode,
        reference: input.reference.trim(),
        paidAt: input.paidAt,
        proofStorageKey: input.proofStorageKey?.trim() || null,
        proofFilename: input.proofFilename?.trim() || null,
        proofMimeType: input.proofMimeType?.trim() || null,
        notes: input.notes?.trim() || null,
        status: 'pending_review',
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: null,
      action: 'payment_proof.submitted_public',
      entityType: 'invoice_proof_submission',
      entityId: row.id,
      afterJson: {
        invoiceNo: invRow.invoiceNo,
        amountPaise: row.amountPaise,
        mode: row.mode,
        reference: row.reference,
      },
    });
    return row;
  });

  // Notify agency staff immediately with Web Push + sound so they review and reminders pause cleanly
  const staffIds = await resolveClientOwnerAndManagerUserIds(db, clientRow.id);
  const amountFormatted = formatInrFromPaise(input.amountPaise);
  if (staffIds.length > 0) {
    await db.insert(notifications).values(
      staffIds.map((uid) => ({
        userId: uid,
        type: 'payment_proof_submitted',
        title: `UTR Proof Submitted: ${invRow.invoiceNo}`,
        body: `${clientRow.businessName} submitted ${amountFormatted} (${input.mode.toUpperCase()} Ref: ${input.reference.trim()}). Review in Payments.`,
      })),
    );
    await sendWebPushToUsers(db, staffIds, {
      title: `Verify Payment Proof: ${clientRow.businessName}`,
      body: `${amountFormatted} via ${input.mode.toUpperCase()} (UTR ${input.reference.trim()}).`,
      url: '/admin/payments',
      tag: `proof-${inserted.id}`,
      soundCue: 'payment',
    }).catch(() => {});
  }

  return { id: inserted.id, status: inserted.status, invoiceNo: invRow.invoiceNo };
}

export async function getPublicLinkMetaForUpload(db: AppDatabase, rawToken: string) {
  const { invRow, clientRow } = await resolvePublicContextByToken(db, rawToken);
  if (invRow.status !== 'issued' && invRow.status !== 'partially_paid') {
    throw new AppError(409, 'CONFLICT', 'Invoice does not accept proof uploads');
  }
  return { invoiceId: invRow.id, clientId: clientRow.id };
}

export async function listProofSubmissions(
  db: AppDatabase,
  ctx: AuthContext,
  statusFilter?: 'pending_review' | 'approved' | 'rejected',
): Promise<InvoiceProofSubmissionRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const conditions = [];
  if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(invoiceProofSubmissions.clientId, assigned));
  }
  if (statusFilter) {
    conditions.push(eq(invoiceProofSubmissions.status, statusFilter));
  }

  const rows = await db
    .select({
      proof: invoiceProofSubmissions,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(invoiceProofSubmissions)
    .innerJoin(clients, eq(invoiceProofSubmissions.clientId, clients.id))
    .innerJoin(invoices, eq(invoiceProofSubmissions.invoiceId, invoices.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(invoiceProofSubmissions.createdAt));

  return rows.map((r) => ({
    ...r.proof,
    status: r.proof.status as 'pending_review' | 'approved' | 'rejected',
    clientName: r.clientName,
    invoiceNo: r.invoiceNo,
  }));
}

export async function reviewProofSubmission(
  db: AppDatabase,
  ctx: AuthContext,
  submissionId: string,
  input: { decision: 'approve' | 'reject'; reason?: string | null },
): Promise<InvoiceProofSubmissionRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(invoiceProofSubmissions)
    .where(eq(invoiceProofSubmissions.id, submissionId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Payment proof submission not found');
  }

  if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    assertClientAccess(ctx, existing.clientId, assigned);
  }
  if (existing.status !== 'pending_review') {
    throw new AppError(409, 'CONFLICT', `Proof submission is already ${existing.status}`);
  }

  const now = new Date();
  let approvedAllocation: { paymentId: string; invoiceNo: string | null; isFullyPaid: boolean } | null =
    null;

  await db.transaction(async (tx) => {
    if (input.decision === 'approve') {
      approvedAllocation = await applyPaymentAllocationTx(tx, {
        actorUserId: ctx.userId,
        clientId: existing.clientId,
        invoiceId: existing.invoiceId,
        amountPaise: existing.amountPaise,
        paidAt: existing.paidAt,
        mode: existing.mode,
        reference: existing.reference,
        proofStorageKey: existing.proofStorageKey,
        proofFilename: existing.proofFilename,
        proofMimeType: existing.proofMimeType,
        notes: existing.notes
          ? `Approved client UTR proof: ${existing.notes}`
          : 'Approved client UTR proof submission',
      });

      await tx
        .update(invoiceProofSubmissions)
        .set({
          status: 'approved',
          reviewedBy: ctx.userId,
          reviewedAt: now,
          paymentId: approvedAllocation.paymentId,
        })
        .where(eq(invoiceProofSubmissions.id, submissionId));
    } else {
      await tx
        .update(invoiceProofSubmissions)
        .set({
          status: 'rejected',
          reviewedBy: ctx.userId,
          reviewedAt: now,
          rejectionReason: input.reason?.trim() || 'Unable to verify transaction reference',
        })
        .where(eq(invoiceProofSubmissions.id, submissionId));

      const clientUsers = await resolveClientPortalUserIds(tx, existing.clientId);
      if (clientUsers.length > 0) {
        await tx.insert(notifications).values(
          clientUsers.map((uid) => ({
            userId: uid,
            type: 'payment_proof_rejected',
            title: 'Payment Proof Needs Attention',
            body: `Reference ${existing.reference} could not be verified: ${input.reason?.trim() || 'Please check details and re-submit.'}`,
          })),
        );
      }

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'payment_proof.rejected',
        entityType: 'invoice_proof_submission',
        entityId: submissionId,
        afterJson: { reason: input.reason?.trim() || null },
      });
    }
  });

  if (approvedAllocation) {
    const alloc = approvedAllocation as {
      paymentId: string;
      invoiceNo: string | null;
      isFullyPaid: boolean;
    };
    await handlePaymentSettlementSideEffects(db, {
      clientId: existing.clientId,
      invoiceId: existing.invoiceId,
      invoiceNo: alloc.invoiceNo,
      paymentId: alloc.paymentId,
      amountPaise: existing.amountPaise,
      mode: existing.mode,
      reference: existing.reference,
      isFullyPaid: alloc.isFullyPaid,
    });
  }

  const [updated] = await db
    .select({
      proof: invoiceProofSubmissions,
      clientName: clients.businessName,
      invoiceNo: invoices.invoiceNo,
    })
    .from(invoiceProofSubmissions)
    .innerJoin(clients, eq(invoiceProofSubmissions.clientId, clients.id))
    .innerJoin(invoices, eq(invoiceProofSubmissions.invoiceId, invoices.id))
    .where(eq(invoiceProofSubmissions.id, submissionId))
    .limit(1);

  return {
    ...updated.proof,
    status: updated.proof.status as 'pending_review' | 'approved' | 'rejected',
    clientName: updated.clientName,
    invoiceNo: updated.invoiceNo,
  };
}
