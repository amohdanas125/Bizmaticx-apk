import crypto from 'node:crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import { clients, gatewayOrders, gatewayWebhookEvents, invoices } from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { getPaymentGatewayEnv } from '@/lib/env';
import { applyPaymentAllocationTx } from '@/modules/billing-payments/service';
import { handlePaymentSettlementSideEffects } from '@/modules/billing-payments/settlement-effects';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { recordAuditLog } from '@/modules/identity-access/audit';
import { assertClientAccess, assertHasRole } from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import {
  createProviderGatewayOrder,
  deriveWebhookEventId,
  signCheckoutPayload,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from './provider';
import type { GatewayCheckoutSession, GatewayOrderRecord, WebhookProcessResult } from './types';

function getPgErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  if ('code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  if ('cause' in err) {
    return getPgErrorCode((err as { cause?: unknown }).cause);
  }
  return null;
}

async function assertScopedInvoiceAccess(
  db: DbExecutor,
  ctx: AuthContext,
  targetClientId: string,
): Promise<void> {
  if (ctx.role === 'super_admin' || ctx.role === 'client') {
    assertClientAccess(ctx, targetClientId);
    return;
  }
  const assigned = await listAssignedClientIds(db, ctx.userId);
  assertClientAccess(ctx, targetClientId, assigned);
}

async function hydrateOrders(
  db: DbExecutor,
  rows: (typeof gatewayOrders.$inferSelect)[],
): Promise<GatewayOrderRecord[]> {
  if (rows.length === 0) return [];
  const clientIds = Array.from(new Set(rows.map((r) => r.clientId)));
  const invoiceIds = Array.from(new Set(rows.map((r) => r.invoiceId)));

  const [clientRows, invoiceRows] = await Promise.all([
    db
      .select({ id: clients.id, businessName: clients.businessName })
      .from(clients)
      .where(inArray(clients.id, clientIds)),
    db
      .select({ id: invoices.id, invoiceNo: invoices.invoiceNo })
      .from(invoices)
      .where(inArray(invoices.id, invoiceIds)),
  ]);

  const clientMap = new Map(clientRows.map((c) => [c.id, c.businessName]));
  const invoiceMap = new Map(invoiceRows.map((i) => [i.id, i.invoiceNo]));

  return rows.map((row) => ({
    ...row,
    clientName: clientMap.get(row.clientId) ?? 'Client',
    invoiceNo: invoiceMap.get(row.invoiceId) ?? row.receiptRef,
  }));
}

export async function listGatewayOrders(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string; invoiceId?: string },
): Promise<GatewayOrderRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'client']);

  const conditions = [];
  if (ctx.role === 'client') {
    if (!ctx.clientId) return [];
    conditions.push(eq(gatewayOrders.clientId, ctx.clientId));
  } else if (ctx.role === 'admin_manager') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(gatewayOrders.clientId, assigned));
  }

  if (filter?.clientId) conditions.push(eq(gatewayOrders.clientId, filter.clientId));
  if (filter?.invoiceId) conditions.push(eq(gatewayOrders.invoiceId, filter.invoiceId));

  const rows = await db
    .select()
    .from(gatewayOrders)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(gatewayOrders.createdAt));

  return hydrateOrders(db, rows);
}

export async function createGatewayOrder(
  db: AppDatabase,
  ctx: AuthContext,
  input: { invoiceId: string; amountPaise?: number },
): Promise<GatewayCheckoutSession> {
  assertHasRole(ctx, ['client', 'super_admin', 'admin_manager']);

  const [invRow] = await db
    .select({
      invoice: invoices,
      clientName: clients.businessName,
    })
    .from(invoices)
    .innerJoin(clients, eq(invoices.clientId, clients.id))
    .where(eq(invoices.id, input.invoiceId))
    .limit(1);

  if (!invRow) {
    throw new AppError(404, 'NOT_FOUND', 'Invoice not found');
  }

  await assertScopedInvoiceAccess(db, ctx, invRow.invoice.clientId);

  if (invRow.invoice.status !== 'issued' && invRow.invoice.status !== 'partially_paid') {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `Online payment requires an issued or partially paid invoice (current: ${invRow.invoice.status})`,
    );
  }

  const amountPaise = input.amountPaise ?? invRow.invoice.outstandingPaise;
  if (!Number.isInteger(amountPaise) || amountPaise <= 0) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Payment amount must be greater than zero');
  }
  if (amountPaise > invRow.invoice.outstandingPaise) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Requested online payment exceeds remaining invoice balance',
    );
  }

  const providerOrder = await createProviderGatewayOrder({
    amountPaise,
    currency: 'INR',
    receiptRef: invRow.invoice.invoiceNo,
    notes: {
      invoiceId: invRow.invoice.id,
      invoiceNo: invRow.invoice.invoiceNo,
      clientId: invRow.invoice.clientId,
    },
  });

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(gatewayOrders)
      .values({
        clientId: invRow.invoice.clientId,
        invoiceId: invRow.invoice.id,
        createdByUserId: ctx.userId,
        provider: providerOrder.provider,
        providerOrderId: providerOrder.providerOrderId,
        amountPaise,
        currency: 'INR',
        status: 'created',
        checkoutUrl: providerOrder.checkoutUrl,
        receiptRef: invRow.invoice.invoiceNo,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'gateway_order.created',
      entityType: 'gateway_order',
      entityId: row.id,
      afterJson: {
        provider: row.provider,
        providerOrderId: row.providerOrderId,
        invoiceId: row.invoiceId,
        amountPaise: row.amountPaise,
      },
    });

    return row;
  });

  const [hydrated] = await hydrateOrders(db, [inserted]);

  return {
    order: hydrated,
    checkout: {
      provider: providerOrder.provider,
      keyId: providerOrder.keyId,
      providerOrderId: hydrated.providerOrderId,
      amountPaise: hydrated.amountPaise,
      currency: hydrated.currency,
      invoiceNo: hydrated.invoiceNo,
      clientName: hydrated.clientName,
    },
  };
}

async function settleCapturedOrderTx(
  tx: DbExecutor,
  params: {
    providerOrderId: string;
    providerPaymentId: string;
    actorUserId: string;
    via: 'checkout_verify' | 'webhook';
  },
): Promise<{
  alreadySettled: boolean;
  order: typeof gatewayOrders.$inferSelect;
  invoiceNo?: string | null;
  isFullyPaid?: boolean;
}> {
  const [lockedOrder] = await tx
    .select()
    .from(gatewayOrders)
    .where(eq(gatewayOrders.providerOrderId, params.providerOrderId))
    .for('update');

  if (!lockedOrder) {
    throw new AppError(404, 'NOT_FOUND', 'Gateway order not found');
  }

  if (lockedOrder.status === 'captured' && lockedOrder.paymentId) {
    return { alreadySettled: true, order: lockedOrder };
  }

  const allocation = await applyPaymentAllocationTx(tx, {
    actorUserId: params.actorUserId,
    clientId: lockedOrder.clientId,
    invoiceId: lockedOrder.invoiceId,
    amountPaise: lockedOrder.amountPaise,
    paidAt: getIstTodayIso(),
    mode: 'gateway',
    reference: params.providerPaymentId,
    notes: `Online payment (${lockedOrder.provider} order ${lockedOrder.providerOrderId} via ${params.via})`,
  });

  const now = new Date();
  const [updated] = await tx
    .update(gatewayOrders)
    .set({
      providerPaymentId: params.providerPaymentId,
      paymentId: allocation.paymentId,
      status: 'captured',
      paidAt: now,
      failureReason: null,
      updatedAt: now,
    })
    .where(eq(gatewayOrders.id, lockedOrder.id))
    .returning();

  await recordAuditLog(tx, {
    actorUserId: params.actorUserId,
    action: 'gateway_order.captured',
    entityType: 'gateway_order',
    entityId: updated.id,
    afterJson: {
      providerOrderId: updated.providerOrderId,
      providerPaymentId: updated.providerPaymentId,
      paymentId: updated.paymentId,
      via: params.via,
    },
  });

  return {
    alreadySettled: false,
    order: updated,
    invoiceNo: allocation.invoiceNo,
    isFullyPaid: allocation.isFullyPaid,
  };
}

export async function verifyAndCaptureGatewayPayment(
  db: AppDatabase,
  ctx: AuthContext,
  input: { orderId: string; paymentId: string; signature: string },
  secretOverride?: string,
): Promise<{ order: GatewayOrderRecord; alreadySettled: boolean }> {
  assertHasRole(ctx, ['client', 'super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(gatewayOrders)
    .where(eq(gatewayOrders.providerOrderId, input.orderId))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Gateway order not found');
  }

  await assertScopedInvoiceAccess(db, ctx, existing.clientId);

  const valid = verifyCheckoutSignature(
    input.orderId,
    input.paymentId,
    input.signature,
    secretOverride,
  );
  if (!valid) {
    throw new AppError(403, 'FORBIDDEN', 'Invalid gateway payment signature');
  }

  try {
    const settled = await db.transaction(async (tx) => {
      return settleCapturedOrderTx(tx, {
        providerOrderId: input.orderId,
        providerPaymentId: input.paymentId,
        actorUserId: ctx.userId,
        via: 'checkout_verify',
      });
    });

    if (!settled.alreadySettled && settled.order.paymentId) {
      await handlePaymentSettlementSideEffects(db, {
        clientId: settled.order.clientId,
        invoiceId: settled.order.invoiceId,
        invoiceNo: settled.invoiceNo ?? null,
        paymentId: settled.order.paymentId,
        amountPaise: settled.order.amountPaise,
        mode: 'gateway',
        reference: settled.order.providerPaymentId,
        isFullyPaid: Boolean(settled.isFullyPaid),
        notifyStaff: true,
      });
    }

    const [hydrated] = await hydrateOrders(db, [settled.order]);
    return { order: hydrated, alreadySettled: settled.alreadySettled };
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new AppError(409, 'CONFLICT', 'This gateway payment reference has already been captured');
    }
    throw err;
  }
}

export async function completeSandboxGatewayOrder(
  db: AppDatabase,
  ctx: AuthContext,
  input: { orderId: string; simulateFailure?: boolean; failureReason?: string | null },
): Promise<{ order: GatewayOrderRecord; alreadySettled: boolean }> {
  assertHasRole(ctx, ['client', 'super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(gatewayOrders)
    .where(eq(gatewayOrders.providerOrderId, input.orderId))
    .limit(1);

  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Gateway order not found');
  }
  await assertScopedInvoiceAccess(db, ctx, existing.clientId);

  if (existing.provider !== 'sandbox') {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Sandbox completion cannot be used on live Razorpay orders',
    );
  }

  if (input.simulateFailure) {
    if (existing.status === 'captured') {
      throw new AppError(409, 'CONFLICT', 'Captured order cannot be marked failed');
    }
    const reason = input.failureReason?.trim() || 'Simulated test payment failure';
    const [failedRow] = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(gatewayOrders)
        .set({
          status: 'failed',
          failureReason: reason,
          updatedAt: new Date(),
        })
        .where(eq(gatewayOrders.id, existing.id))
        .returning();

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'gateway_order.failed',
        entityType: 'gateway_order',
        entityId: row.id,
        afterJson: { providerOrderId: row.providerOrderId, reason },
      });
      return [row];
    });
    const [hydrated] = await hydrateOrders(db, [failedRow]);
    return { order: hydrated, alreadySettled: false };
  }

  const env = getPaymentGatewayEnv();
  if (!env.keySecret) {
    throw new AppError(500, 'INTERNAL_ERROR', 'Sandbox checkout secret is unavailable');
  }

  const paymentId = existing.providerPaymentId ?? `sbx_pay_${crypto.randomBytes(10).toString('hex')}`;
  const signature = signCheckoutPayload(existing.providerOrderId, paymentId, env.keySecret);

  return verifyAndCaptureGatewayPayment(db, ctx, {
    orderId: existing.providerOrderId,
    paymentId,
    signature,
  });
}

interface ParsedRazorpayWebhook {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        amount?: number;
        status?: string;
        error_description?: string;
      };
    };
  };
}

export async function processGatewayWebhook(
  db: AppDatabase,
  input: {
    rawBody: string;
    signatureHeader?: string | null;
    eventIdHeader?: string | null;
    webhookSecretOverride?: string;
  },
): Promise<WebhookProcessResult> {
  const verified = verifyWebhookSignature(
    input.rawBody,
    input.signatureHeader,
    input.webhookSecretOverride,
  );
  if (!verified) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid payment gateway webhook signature');
  }

  let payload: ParsedRazorpayWebhook;
  try {
    payload = JSON.parse(input.rawBody) as ParsedRazorpayWebhook;
  } catch {
    throw new AppError(400, 'BAD_REQUEST', 'Malformed webhook JSON payload');
  }

  const eventId = deriveWebhookEventId(input.rawBody, input.eventIdHeader);
  const eventType = String(payload.event ?? 'unknown');
  const paymentEntity = payload.payload?.payment?.entity;
  const providerOrderId = paymentEntity?.order_id ?? null;
  const providerPaymentId = paymentEntity?.id ?? null;

  const [existingEvent] = await db
    .select()
    .from(gatewayWebhookEvents)
    .where(eq(gatewayWebhookEvents.providerEventId, eventId))
    .limit(1);

  if (existingEvent) {
    return {
      eventId,
      eventType,
      processingStatus: 'ignored_duplicate',
      duplicate: true,
      orderId: existingEvent.providerOrderId,
      paymentId: null,
    };
  }

  try {
    let settledOrderForNotification: {
      clientId: string;
      invoiceId: string;
      invoiceNo: string | null;
      paymentId: string;
      amountPaise: number;
      reference: string | null;
      isFullyPaid: boolean;
    } | null = null;

    const txResult = await db.transaction(async (tx) => {
      let processingStatus: WebhookProcessResult['processingStatus'] = 'ignored_unhandled';
      let capturedPaymentId: string | null = null;

      if ((eventType === 'payment.captured' || eventType === 'order.paid') && providerOrderId && providerPaymentId) {
        const [orderRow] = await tx
          .select()
          .from(gatewayOrders)
          .where(eq(gatewayOrders.providerOrderId, providerOrderId))
          .limit(1);

        if (!orderRow) {
          processingStatus = 'failed';
        } else if (
          typeof paymentEntity?.amount === 'number' &&
          paymentEntity.amount !== orderRow.amountPaise
        ) {
          processingStatus = 'failed';
          await tx
            .update(gatewayOrders)
            .set({
              status: 'failed',
              failureReason: 'Webhook amount mismatch against gateway order',
              updatedAt: new Date(),
            })
            .where(eq(gatewayOrders.id, orderRow.id));
        } else if (orderRow.status === 'captured' && orderRow.paymentId) {
          processingStatus = 'ignored_duplicate';
          capturedPaymentId = orderRow.paymentId;
        } else {
          const settled = await settleCapturedOrderTx(tx, {
            providerOrderId,
            providerPaymentId,
            actorUserId: orderRow.createdByUserId,
            via: 'webhook',
          });
          processingStatus = settled.alreadySettled ? 'ignored_duplicate' : 'processed';
          capturedPaymentId = settled.order.paymentId;
          if (!settled.alreadySettled && settled.order.paymentId) {
            settledOrderForNotification = {
              clientId: settled.order.clientId,
              invoiceId: settled.order.invoiceId,
              invoiceNo: settled.invoiceNo ?? null,
              paymentId: settled.order.paymentId,
              amountPaise: settled.order.amountPaise,
              reference: settled.order.providerPaymentId,
              isFullyPaid: Boolean(settled.isFullyPaid),
            };
          }
        }
      } else if (eventType === 'payment.failed' && providerOrderId) {
        const [orderRow] = await tx
          .select()
          .from(gatewayOrders)
          .where(eq(gatewayOrders.providerOrderId, providerOrderId))
          .limit(1);

        if (orderRow && orderRow.status === 'created') {
          await tx
            .update(gatewayOrders)
            .set({
              status: 'failed',
              providerPaymentId,
              failureReason: paymentEntity?.error_description || 'Gateway reported payment failure',
              updatedAt: new Date(),
            })
            .where(eq(gatewayOrders.id, orderRow.id));
          processingStatus = 'processed';
        }
      }

      await tx.insert(gatewayWebhookEvents).values({
        provider: 'razorpay',
        providerEventId: eventId,
        eventType,
        providerOrderId,
        providerPaymentId,
        signatureVerified: true,
        processingStatus,
        payloadJson: payload as Record<string, unknown>,
      });

      return {
        eventId,
        eventType,
        processingStatus,
        duplicate: processingStatus === 'ignored_duplicate',
        orderId: providerOrderId,
        paymentId: capturedPaymentId,
      };
    });

    if (settledOrderForNotification) {
      const n = settledOrderForNotification as {
        clientId: string;
        invoiceId: string;
        invoiceNo: string | null;
        paymentId: string;
        amountPaise: number;
        reference: string | null;
        isFullyPaid: boolean;
      };
      await handlePaymentSettlementSideEffects(db, {
        clientId: n.clientId,
        invoiceId: n.invoiceId,
        invoiceNo: n.invoiceNo,
        paymentId: n.paymentId,
        amountPaise: n.amountPaise,
        mode: 'gateway',
        reference: n.reference,
        isFullyPaid: n.isFullyPaid,
        notifyStaff: true,
      });
    }

    return txResult;
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      return {
        eventId,
        eventType,
        processingStatus: 'ignored_duplicate',
        duplicate: true,
        orderId: providerOrderId,
        paymentId: null,
      };
    }
    throw err;
  }
}
