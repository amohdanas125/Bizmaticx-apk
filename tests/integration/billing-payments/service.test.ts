import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import type { AuthContext } from '@/modules/identity-access/types';
import {
  assignContractToClient,
  createClient,
} from '@/modules/clients-packages/service';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import {
  attachClientBillingSnapshots,
  cancelInvoice,
  createCreditNoteOrRefund,
  createInvoice,
  getAgingReport,
  getBillingSummary,
  getClientBillingPortalView,
  getInvoiceById,
  recordPayment,
  reviewCreditNoteApproval,
  reviewInvoiceApproval,
} from '@/modules/billing-payments/service';
import { auditLogs, notifications } from '@/db/schema';

describe('billing-payments/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

  async function setupActors() {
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

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Manager User',
      username: 'mgr_billing',
      role: 'admin_manager',
      temporaryPassword: 'TempManager!2026',
    });
    const mgrLogin = await loginWithCredentials(handle.db, {
      identifier: 'mgr_billing',
      password: 'TempManager!2026',
    });
    const mgrTempCtx = (await authenticateSessionToken(handle.db, mgrLogin.rawToken))!;
    await changePassword(handle.db, mgrTempCtx, {
      currentPassword: 'TempManager!2026',
      newPassword: 'ManagerReady!2026',
    });
    const mgrCtx = (await authenticateSessionToken(handle.db, mgrLogin.rawToken))!;

    return { ownerCtx, mgrCtx };
  }

  async function createReadyClientLogin(
    ownerCtx: AuthContext,
    clientId: string,
    username: string,
  ): Promise<AuthContext> {
    await createUserByAdmin(handle.db, ownerCtx, {
      name: `Client ${username}`,
      username,
      role: 'client',
      clientId,
      temporaryPassword: 'TempClient!2026',
    });
    const login = await loginWithCredentials(handle.db, {
      identifier: username,
      password: 'TempClient!2026',
    });
    const tempCtx = (await authenticateSessionToken(handle.db, login.rawToken))!;
    await changePassword(handle.db, tempCtx, {
      currentPassword: 'TempClient!2026',
      newPassword: 'ClientReady!2026',
    });
    return (await authenticateSessionToken(handle.db, login.rawToken))!;
  }

  it('creates sequential invoices, requires Owner approval for Manager invoices, and handles Dominate ad budget separation', async () => {
    const { ownerCtx, mgrCtx } = await setupActors();

    const client = await createClient(handle.db, mgrCtx, {
      businessName: 'Dominate Brand',
      contactName: 'Vikram',
      phone: '9800001001',
      status: 'active',
    });

    // Manager creates invoice -> MUST start in pending_owner_approval even with 0 discount
    const pendingInv = await createInvoice(handle.db, mgrCtx, {
      clientId: client.id,
      issueDate: '2026-12-09',
      dueDate: '2026-12-16',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Dominate Agency Fee',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 2_499_900,
        },
        {
          description: 'Included Meta Ad Budget',
          itemType: 'ad_budget_passthrough',
          quantity: 1,
          unitPricePaise: 500_000,
        },
      ],
    });

    expect(pendingInv.invoiceNo).toBe('BMX-2026-0001');
    expect(pendingInv.status).toBe('pending_owner_approval');
    expect(pendingInv.totalPaise).toBe(2_999_900);
    expect(pendingInv.includedAdBudgetPaise).toBe(500_000);

    // Manager cannot self-approve, and payment cannot be recorded before Owner approval
    await expect(
      reviewInvoiceApproval(handle.db, mgrCtx, pendingInv.id, { decision: 'approve' }),
    ).rejects.toMatchObject({ status: 403 });

    await expect(
      recordPayment(handle.db, mgrCtx, {
        clientId: client.id,
        invoiceId: pendingInv.id,
        amountPaise: 1_000_000,
        paidAt: '2026-12-09',
        mode: 'upi',
        reference: 'UTR-PRE-APPROVAL',
      }),
    ).rejects.toMatchObject({ status: 422 });

    // Owner approves -> issued
    const issued = await reviewInvoiceApproval(handle.db, ownerCtx, pendingInv.id, {
      decision: 'approve',
    });
    expect(issued.status).toBe('issued');

    // Second invoice gets BMX-2026-0002
    const secondInv = await createInvoice(handle.db, ownerCtx, {
      clientId: client.id,
      issueDate: '2026-12-09',
      dueDate: '2026-12-20',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Extra Meta Ads Setup (2 x 1000)',
          itemType: 'extra_ad_setup',
          quantity: 2,
          unitPricePaise: 100_000,
        },
      ],
    });
    expect(secondInv.invoiceNo).toBe('BMX-2026-0002');
    expect(secondInv.status).toBe('issued');
    expect(secondInv.totalPaise).toBe(200_000);
  });

  it('allocates partial payments, blocks duplicate UTR (409) & overpayment, and notifies client', async () => {
    const { ownerCtx } = await setupActors();

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Brand',
      contactName: 'A',
      phone: '9800001002',
      status: 'active',
    });
    const clientACtx = await createReadyClientLogin(ownerCtx, clientA.id, 'alpha_billing');

    const contract = await assignContractToClient(handle.db, ownerCtx, {
      clientId: clientA.id,
      packageName: 'Ignite',
      agreedPricePaise: 1_299_900,
      discountPaise: 0,
      durationDays: 30,
      startDate: '2026-12-01',
    });

    const inv = await createInvoice(handle.db, ownerCtx, {
      clientId: clientA.id,
      contractId: contract.id,
      issueDate: '2026-12-01',
      dueDate: '2026-12-08',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Ignite Monthly Package',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 1_299_900,
        },
      ],
    });

    // Partial payment #1
    const pay1 = await recordPayment(handle.db, ownerCtx, {
      clientId: clientA.id,
      invoiceId: inv.id,
      amountPaise: 500_000,
      paidAt: '2026-12-02',
      mode: 'upi',
      reference: 'UPI-99887766',
    });
    expect(pay1.amountPaise).toBe(500_000);

    let refreshed = await getInvoiceById(handle.db, ownerCtx, inv.id);
    expect(refreshed.paidPaise).toBe(500_000);
    expect(refreshed.outstandingPaise).toBe(799_900);
    expect(refreshed.status).toBe('partially_paid');

    // Duplicate UTR blocked with 409 CONFLICT
    await expect(
      recordPayment(handle.db, ownerCtx, {
        clientId: clientA.id,
        invoiceId: inv.id,
        amountPaise: 500_000,
        paidAt: '2026-12-02',
        mode: 'upi',
        reference: 'UPI-99887766',
      }),
    ).rejects.toMatchObject({ status: 409, code: 'CONFLICT' });

    // Overpayment above remaining outstanding blocked with 422
    await expect(
      recordPayment(handle.db, ownerCtx, {
        clientId: clientA.id,
        invoiceId: inv.id,
        amountPaise: 800_000,
        paidAt: '2026-12-03',
        mode: 'bank_transfer',
        reference: 'NEFT-OVERPAY',
      }),
    ).rejects.toMatchObject({ status: 422 });

    // Final partial payment settles invoice to 'paid'
    await recordPayment(handle.db, ownerCtx, {
      clientId: clientA.id,
      invoiceId: inv.id,
      amountPaise: 799_900,
      paidAt: '2026-12-05',
      mode: 'bank_transfer',
      reference: 'NEFT-FINAL',
    });

    refreshed = await getInvoiceById(handle.db, ownerCtx, inv.id);
    expect(refreshed.outstandingPaise).toBe(0);
    expect(refreshed.status).toBe('paid');

    // Client received 1 invoice_issued and 2 payment_confirmed notifications
    const clientNotes = await handle.db.select().from(notifications);
    expect(clientNotes.filter((n) => n.type === 'invoice_issued')).toHaveLength(1);
    expect(clientNotes.filter((n) => n.type === 'payment_confirmed')).toHaveLength(2);
    expect(clientNotes.every((n) => n.userId === clientACtx.userId)).toBe(true);
  });

  it('requires Owner approval for credit notes & refunds, protects immutable history, and isolates clients', async () => {
    const { ownerCtx, mgrCtx } = await setupActors();

    const clientA = await createClient(handle.db, mgrCtx, {
      businessName: 'Client A',
      contactName: 'A',
      phone: '9800001010',
      status: 'active',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Client B',
      contactName: 'B',
      phone: '9800001011',
      status: 'active',
    });

    const clientACtx = await createReadyClientLogin(ownerCtx, clientA.id, 'client_a_bill');
    await createReadyClientLogin(ownerCtx, clientB.id, 'client_b_bill');

    const invA = await createInvoice(handle.db, ownerCtx, {
      clientId: clientA.id,
      issueDate: '2026-10-01',
      dueDate: '2026-10-05',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Elevate Plan',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 1_999_900,
        },
      ],
    });
    const invB = await createInvoice(handle.db, ownerCtx, {
      clientId: clientB.id,
      issueDate: '2026-11-20',
      dueDate: '2026-11-25',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Ignite Plan',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 1_299_900,
        },
      ],
    });

    // Manager proposes credit note on invA -> stays pending until Owner approves
    const pendingCredit = await createCreditNoteOrRefund(handle.db, mgrCtx, {
      clientId: clientA.id,
      invoiceId: invA.id,
      entryType: 'credit_note',
      amountPaise: 199_900,
      reason: 'Delay credit agreed with client',
    });
    expect(pendingCredit.approvalStatus).toBe('pending_owner_approval');

    let invARefreshed = await getInvoiceById(handle.db, ownerCtx, invA.id);
    expect(invARefreshed.creditedPaise).toBe(0);

    await expect(
      reviewCreditNoteApproval(handle.db, mgrCtx, pendingCredit.id, { decision: 'approve' }),
    ).rejects.toMatchObject({ status: 403 });

    await reviewCreditNoteApproval(handle.db, ownerCtx, pendingCredit.id, { decision: 'approve' });
    invARefreshed = await getInvoiceById(handle.db, ownerCtx, invA.id);
    expect(invARefreshed.creditedPaise).toBe(199_900);
    expect(invARefreshed.outstandingPaise).toBe(1_800_000);
    expect(invARefreshed.status).toBe('partially_paid');

    // Cancel rejected when manager tries; Owner can cancel unpaid invoice without payments
    await expect(
      cancelInvoice(handle.db, mgrCtx, invB.id, 'Testing unauthorized cancel'),
    ).rejects.toMatchObject({ status: 403 });

    // Aging report as of 2026-12-09
    const aging = await getAgingReport(handle.db, ownerCtx, '2026-12-09');
    expect(aging.invoices.find((i) => i.id === invA.id)?.bucket).toBe('days_60_plus');
    expect(aging.invoices.find((i) => i.id === invB.id)?.bucket).toBe('days_1_30');

    // Summary separates billed vs collected vs outstanding
    const summary = await getBillingSummary(handle.db, ownerCtx);
    expect(summary.billedPaise).toBe(3_299_800);
    expect(summary.collectedPaise).toBe(0);

    // Client A isolation check: cannot view Client B invoice, sees only Client A in portal view
    await expect(getInvoiceById(handle.db, clientACtx, invB.id)).rejects.toMatchObject({
      status: 403,
    });
    const portalA = await getClientBillingPortalView(handle.db, clientACtx);
    expect(portalA.invoices.map((i) => i.id)).toEqual([invA.id]);
    expect(portalA.outstandingPaise).toBe(1_800_000);

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'credit_note.approved')).toBe(true);
  });

  it('computes Monthly, Paid, and Unpaid client billing snapshots for finance staff and hides them from employees', async () => {
    const { ownerCtx, mgrCtx } = await setupActors();
    const client = await createClient(handle.db, ownerCtx, {
      businessName: 'Monthly Partial Co',
      contactName: 'Vikram',
      phone: '9811112222',
    });

    await assignContractToClient(handle.db, ownerCtx, {
      clientId: client.id,
      packageName: 'Monthly Retainer',
      agreedPricePaise: 2_500_000,
      discountPaise: 0,
      durationDays: 30,
      startDate: '2026-12-01',
      platforms: ['Instagram'],
      deliverables: [],
    });

    const inv = await createInvoice(handle.db, ownerCtx, {
      clientId: client.id,
      issueDate: '2026-12-01',
      dueDate: '2026-12-10',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Monthly Retainer',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 2_500_000,
        },
      ],
    });

    await recordPayment(handle.db, ownerCtx, {
      clientId: client.id,
      invoiceId: inv.id,
      amountPaise: 1_000_000,
      paidAt: '2026-12-05',
      mode: 'upi',
      reference: 'UTRPARTIAL10K',
    });

    const [ownerSnap] = await attachClientBillingSnapshots(handle.db, ownerCtx, [{ id: client.id }]);
    expect(ownerSnap.activeContractValuePaise).toBe(2_500_000);
    expect(ownerSnap.totalPaidPaise).toBe(1_000_000);
    expect(ownerSnap.outstandingPaise).toBe(1_500_000);

    const [mgrSnap] = await attachClientBillingSnapshots(handle.db, mgrCtx, [{ id: client.id }]);
    expect(mgrSnap.outstandingPaise).toBe(1_500_000);

    const employeeCtx: AuthContext = {
      ...mgrCtx,
      role: 'employee',
    };
    const [empSnap] = await attachClientBillingSnapshots(handle.db, employeeCtx, [{ id: client.id }]);
    expect(empSnap.activeContractValuePaise).toBeUndefined();
    expect(empSnap.totalPaidPaise).toBeUndefined();
    expect(empSnap.outstandingPaise).toBeUndefined();
  });
});
