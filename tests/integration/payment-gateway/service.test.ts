import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditLogs, notifications, payments } from '@/db/schema';
import { getPaymentGatewayEnv } from '@/lib/env';
import { createInvoice, getInvoiceById } from '@/modules/billing-payments/service';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import { createClient } from '@/modules/clients-packages/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import { signCashfreeWebhookPayload } from '@/modules/payment-gateway/provider';
import {
  completeSandboxGatewayOrder,
  createGatewayOrder,
  listGatewayOrders,
  processGatewayWebhook,
  verifyAndCaptureGatewayPayment,
} from '@/modules/payment-gateway/service';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';

describe('payment-gateway/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    await handle.close();
  });

  async function setupActorsAndInvoice() {
    const owner = await seedOwnerAccount(handle.db, {
      name: 'Owner User',
      email: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    await seedDefaultPackages(handle.db, owner.id);
    const ownerLogin = await loginWithCredentials(handle.db, {
      identifier: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerCtx = (await authenticateSessionToken(handle.db, ownerLogin.rawToken))!;

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Brand',
      contactName: 'Riya Verma',
      phone: '9800000101',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Beta Brand',
      contactName: 'Karan Mehta',
      phone: '9800000102',
    });

    async function makeReadyUser(
      role: 'client' | 'employee',
      username: string,
      clientId?: string,
    ) {
      await createUserByAdmin(handle.db, ownerCtx, {
        name: username,
        username,
        role,
        clientId: clientId ?? null,
        temporaryPassword: 'TempPass!2026',
      });
      const login = await loginWithCredentials(handle.db, {
        identifier: username,
        password: 'TempPass!2026',
      });
      const tempCtx = (await authenticateSessionToken(handle.db, login.rawToken))!;
      await changePassword(handle.db, tempCtx, {
        currentPassword: 'TempPass!2026',
        newPassword: 'ReadyPass!2026',
      });
      return (await authenticateSessionToken(handle.db, login.rawToken))!;
    }

    const clientACtx = await makeReadyUser('client', 'client_alpha_gw', clientA.id);
    const clientBCtx = await makeReadyUser('client', 'client_beta_gw', clientB.id);
    const empCtx = await makeReadyUser('employee', 'emp_gw');

    const invoiceA = await createInvoice(handle.db, ownerCtx, {
      clientId: clientA.id,
      issueDate: '2026-12-01',
      dueDate: '2026-12-15',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Ignite Monthly Retainer',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 1299900,
        },
      ],
    });

    return { ownerCtx, clientA, clientACtx, clientBCtx, empCtx, invoiceA };
  }

  it('enforces client isolation, amount guards, signature verification, and settles invoice via sandbox checkout', async () => {
    const { ownerCtx, clientACtx, clientBCtx, empCtx, invoiceA } = await setupActorsAndInvoice();

    // Cross-tenant and employee blocking
    await expect(
      createGatewayOrder(handle.db, clientBCtx, { invoiceId: invoiceA.id }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      createGatewayOrder(handle.db, empCtx, { invoiceId: invoiceA.id }),
    ).rejects.toMatchObject({ status: 403 });

    // Overpayment blocked
    await expect(
      createGatewayOrder(handle.db, clientACtx, {
        invoiceId: invoiceA.id,
        amountPaise: 1300000,
      }),
    ).rejects.toMatchObject({ status: 422 });

    // Partial gateway order by Client A
    const session = await createGatewayOrder(handle.db, clientACtx, {
      invoiceId: invoiceA.id,
      amountPaise: 500000,
    });
    expect(session.order.provider).toBe('sandbox');
    expect(session.order.amountPaise).toBe(500000);

    // Client B sees empty orders & gets 403 on direct capture
    expect(await listGatewayOrders(handle.db, clientBCtx)).toEqual([]);
    await expect(
      verifyAndCaptureGatewayPayment(handle.db, clientBCtx, {
        orderId: session.order.providerOrderId,
        paymentId: 'pay_cross_tenant',
        signature: '0123456789abcdef0123456789abcdef',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Forged signature rejected cleanly without updating invoice balance
    await expect(
      verifyAndCaptureGatewayPayment(handle.db, clientACtx, {
        orderId: session.order.providerOrderId,
        paymentId: 'pay_forged',
        signature: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
      }),
    ).rejects.toMatchObject({ status: 403 });

    const beforeCapture = await getInvoiceById(handle.db, ownerCtx, invoiceA.id);
    expect(beforeCapture.paidPaise).toBe(0);

    // Valid sandbox capture allocates partial payment & triggers notification + audit log
    const captured = await completeSandboxGatewayOrder(handle.db, clientACtx, {
      orderId: session.order.providerOrderId,
    });
    expect(captured.alreadySettled).toBe(false);
    expect(captured.order.status).toBe('captured');
    expect(captured.order.paymentId).toBeTruthy();

    // Idempotent second completion does NOT double-credit invoice
    const replayCapture = await completeSandboxGatewayOrder(handle.db, clientACtx, {
      orderId: session.order.providerOrderId,
    });
    expect(replayCapture.alreadySettled).toBe(true);

    const afterCapture = await getInvoiceById(handle.db, ownerCtx, invoiceA.id);
    expect(afterCapture.paidPaise).toBe(500000);
    expect(afterCapture.outstandingPaise).toBe(799900);
    expect(afterCapture.status).toBe('partially_paid');

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'gateway_order.captured')).toBe(true);
    const clientNotifs = await handle.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, clientACtx.userId));
    expect(clientNotifs.some((n) => n.type === 'payment_confirmed')).toBe(true);
  });

  it('rejects unsigned/tampered Cashfree webhooks and prevents duplicate collections on replay', async () => {
    const { ownerCtx, clientACtx, invoiceA } = await setupActorsAndInvoice();
    const session = await createGatewayOrder(handle.db, clientACtx, {
      invoiceId: invoiceA.id,
      amountPaise: 1299900,
    });

    const webhookSecret = getPaymentGatewayEnv().webhookSecret!;
    const webhookTimestamp = '1797847500';

    const tamperedBody = JSON.stringify({
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: {
          order_id: session.order.providerOrderId,
          order_amount: 12999.0,
          order_currency: 'INR',
        },
        payment: {
          cf_payment_id: 'cf_pay_tampered',
          payment_status: 'SUCCESS',
          payment_amount: 1.0,
        },
      },
    });

    // Missing / invalid signature rejected with 401
    await expect(
      processGatewayWebhook(handle.db, {
        rawBody: tamperedBody,
        signatureHeader: 'aW52YWxpZHNpZ25hdHVyZQ==',
        timestampHeader: webhookTimestamp,
        eventIdHeader: 'evt_bad_sig',
      }),
    ).rejects.toMatchObject({ status: 401 });

    // Missing timestamp rejected cleanly with 401
    const tamperedSig = signCashfreeWebhookPayload(tamperedBody, webhookTimestamp, webhookSecret);
    await expect(
      processGatewayWebhook(handle.db, {
        rawBody: tamperedBody,
        signatureHeader: tamperedSig,
        timestampHeader: null,
        eventIdHeader: 'evt_missing_ts',
      }),
    ).rejects.toMatchObject({ status: 401 });

    // Valid signature on amount-mismatched payload marks failed & does not credit invoice
    const mismatchRes = await processGatewayWebhook(handle.db, {
      rawBody: tamperedBody,
      signatureHeader: tamperedSig,
      timestampHeader: webhookTimestamp,
      eventIdHeader: 'evt_tampered_amount',
    });
    expect(mismatchRes.processingStatus).toBe('failed');
    expect((await getInvoiceById(handle.db, ownerCtx, invoiceA.id)).paidPaise).toBe(0);

    // Legit full Cashfree PAYMENT_SUCCESS_WEBHOOK settles invoice cleanly
    const validBody = JSON.stringify({
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: {
          order_id: session.order.providerOrderId,
          order_amount: 12999.0,
          order_currency: 'INR',
        },
        payment: {
          cf_payment_id: 'cf_pay_legit_001',
          payment_status: 'SUCCESS',
          payment_amount: 12999.0,
        },
      },
    });
    const validSig = signCashfreeWebhookPayload(validBody, webhookTimestamp, webhookSecret);

    const firstWebhook = await processGatewayWebhook(handle.db, {
      rawBody: validBody,
      signatureHeader: validSig,
      timestampHeader: webhookTimestamp,
      eventIdHeader: 'evt_legit_001',
    });
    expect(firstWebhook.processingStatus).toBe('processed');
    expect(firstWebhook.duplicate).toBe(false);
    expect(firstWebhook.paymentId).toBeTruthy();

    const paidInvoice = await getInvoiceById(handle.db, ownerCtx, invoiceA.id);
    expect(paidInvoice.paidPaise).toBe(1299900);
    expect(paidInvoice.outstandingPaise).toBe(0);
    expect(paidInvoice.status).toBe('paid');

    // Replay exact same eventId AND different eventId for same captured order
    const replaySameEvt = await processGatewayWebhook(handle.db, {
      rawBody: validBody,
      signatureHeader: validSig,
      timestampHeader: webhookTimestamp,
      eventIdHeader: 'evt_legit_001',
    });
    expect(replaySameEvt.duplicate).toBe(true);
    expect(replaySameEvt.processingStatus).toBe('ignored_duplicate');

    const replayNewEvt = await processGatewayWebhook(handle.db, {
      rawBody: validBody,
      signatureHeader: validSig,
      timestampHeader: webhookTimestamp,
      eventIdHeader: 'evt_legit_002_retry',
    });
    expect(replayNewEvt.duplicate).toBe(true);
    expect(replayNewEvt.processingStatus).toBe('ignored_duplicate');

    const allPayments = await handle.db.select().from(payments);
    expect(allPayments.length).toBe(1);
    expect(allPayments[0].mode).toBe('gateway');
    expect(allPayments[0].reference).toBe('cf_pay_legit_001');
  });

  it('creates and server-verifies live Cashfree order cleanly via PG API', async () => {
    vi.stubEnv('CASHFREE_APP_ID', 'CF_APP_LIVE_TEST');
    vi.stubEnv('CASHFREE_SECRET_KEY', 'cfsk_secret_live_test');
    vi.stubEnv('CASHFREE_ENV', 'sandbox');

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            order_id: 'cf_bmx_live_order_99',
            payment_session_id: 'session_cf_99',
            order_status: 'ACTIVE',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            order_id: 'cf_bmx_live_order_99',
            order_amount: 12999.0,
            order_currency: 'INR',
            order_status: 'PAID',
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              cf_payment_id: '5544332211',
              payment_status: 'SUCCESS',
              payment_amount: 12999.0,
            },
          ]),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const { ownerCtx, clientACtx, invoiceA } = await setupActorsAndInvoice();
    const session = await createGatewayOrder(handle.db, clientACtx, {
      invoiceId: invoiceA.id,
      amountPaise: 1299900,
    });
    expect(session.order.provider).toBe('cashfree');
    expect(session.checkout.provider).toBe('cashfree');
    expect(session.checkout.paymentSessionId).toBe('session_cf_99');

    const captured = await verifyAndCaptureGatewayPayment(handle.db, clientACtx, {
      orderId: session.order.providerOrderId,
    });
    expect(captured.alreadySettled).toBe(false);
    expect(captured.order.status).toBe('captured');
    expect(captured.order.providerPaymentId).toBe('5544332211');

    const paidInvoice = await getInvoiceById(handle.db, ownerCtx, invoiceA.id);
    expect(paidInvoice.status).toBe('paid');
  });
});
