import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLogs } from '@/db/schema';
import { createInvoice, recordPayment } from '@/modules/billing-payments/service';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import { assignClientUser, createClient } from '@/modules/clients-packages/service';
import { createExpense } from '@/modules/expenses-ledger/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import {
  createAdSnapshot,
  generateAccountingExport,
  getAdSpendReconciliation,
  importAdSnapshotsFromCsv,
  listAdSnapshots,
} from '@/modules/ads-accounting/service';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';

describe('ads-accounting/service (PGlite PostgreSQL)', () => {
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

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Brand Co',
      contactName: 'Riya',
      phone: '9800008001',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Beta Brand Co',
      contactName: '=CMD|evil',
      phone: '9800008002',
    });

    async function mkReadyUser(
      role: 'admin_manager' | 'employee' | 'client',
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

    const mgrCtx = await mkReadyUser('admin_manager', 'mgr_ads');
    await assignClientUser(handle.db, ownerCtx, clientA.id, mgrCtx.userId);
    const empCtx = await mkReadyUser('employee', 'emp_ads');
    const clientACtx = await mkReadyUser('client', 'client_a_ads', clientA.id);
    const clientBCtx = await mkReadyUser('client', 'client_b_ads', clientB.id);

    return { ownerCtx, mgrCtx, empCtx, clientACtx, clientBCtx, clientA, clientB };
  }

  it('enforces client tenant isolation, imports CSV & snapshots, reconciles agency fee vs ad spend, and generates Owner-only CSV-safe accounting export', async () => {
    const { ownerCtx, mgrCtx, empCtx, clientACtx, clientBCtx, clientA, clientB } =
      await setupActors();

    // Financial setup for Alpha Brand: Dominate-style invoice (Rs 24,999 fee + Rs 5,000 ad budget)
    const inv = await createInvoice(handle.db, ownerCtx, {
      clientId: clientA.id,
      issueDate: '2026-12-01',
      dueDate: '2026-12-10',
      discountPaise: 0,
      lineItems: [
        {
          description: 'Dominate Agency Fee',
          itemType: 'package_fee',
          quantity: 1,
          unitPricePaise: 2499900,
        },
        {
          description: 'Bundled Meta Ad Budget',
          itemType: 'ad_budget_passthrough',
          quantity: 1,
          unitPricePaise: 500000,
        },
      ],
    });
    await recordPayment(handle.db, ownerCtx, {
      clientId: clientA.id,
      invoiceId: inv.id,
      amountPaise: 2999900,
      paidAt: '2026-12-02',
      mode: 'bank_transfer',
      reference: 'UTR_ADS_001',
    });

    await createExpense(handle.db, ownerCtx, {
      category: 'advertising',
      expenseScope: 'client_included_ad_spend',
      amountPaise: 400000,
      expenseDate: '2026-12-05',
      paidTo: 'Meta Platforms',
      mode: 'card',
      clientId: clientA.id,
      initialStatus: 'paid',
    });

    // Manager A imports Meta CSV for assigned Client A
    const imported = await importAdSnapshotsFromCsv(handle.db, mgrCtx, {
      clientId: clientA.id,
      platform: 'meta_ads',
      csvContent: [
        'Campaign name,Reporting starts,Reporting ends,Amount spent (INR),Impressions,Reach,Link clicks,Results',
        'Dec Lead Campaign,2026-12-01,2026-12-10,3500,45000,32000,820,25',
      ].join('\n'),
    });
    expect(imported.length).toBe(1);
    expect(imported[0].spendPaise).toBe(350000);
    expect(imported[0].cplPaise).toBe(14000);

    // Owner records manual Google snapshot for Client B
    await createAdSnapshot(handle.db, ownerCtx, {
      clientId: clientB.id,
      platform: 'google_ads',
      campaignName: 'Beta Search Campaign',
      reportingPeriodStart: '2026-12-01',
      reportingPeriodEnd: '2026-12-10',
      spendPaise: 200000,
      impressions: 8000,
      reach: 6000,
      clicks: 300,
      leadsCount: 10,
    });

    // Manager scoped out of Client B; Employee & Client blocked from mutating
    await expect(
      listAdSnapshots(handle.db, mgrCtx, { clientId: clientB.id }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(listAdSnapshots(handle.db, empCtx)).rejects.toMatchObject({ status: 403 });
    await expect(
      createAdSnapshot(handle.db, clientACtx, {
        clientId: clientA.id,
        platform: 'meta_ads',
        campaignName: 'Client Bypass',
        reportingPeriodStart: '2026-12-01',
        reportingPeriodEnd: '2026-12-02',
        spendPaise: 1000,
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Client A reads ONLY Client A snapshots; Client B never sees Client A's campaign
    const clientASnaps = await listAdSnapshots(handle.db, clientACtx);
    expect(clientASnaps.length).toBe(1);
    expect(clientASnaps[0].campaignName).toBe('Dec Lead Campaign');

    const clientBSnaps = await listAdSnapshots(handle.db, clientBCtx);
    expect(clientBSnaps.length).toBe(1);
    expect(clientBSnaps[0].campaignName).toBe('Beta Search Campaign');

    // Reconciliation explicitly separates Agency Fee vs Bundled Budget vs Platform Spend
    const recon = await getAdSpendReconciliation(handle.db, clientACtx);
    expect(recon.disclaimer).toContain('never guaranteed solely by ad spend');
    expect(recon.rows.length).toBe(1);
    expect(recon.rows[0].agencyFeeBilledPaise).toBe(2499900);
    expect(recon.rows[0].includedAdBudgetBilledPaise).toBe(500000);
    expect(recon.rows[0].clientPaymentsCollectedPaise).toBe(2999900);
    expect(recon.rows[0].includedAdSpendPaidPaise).toBe(400000);
    expect(recon.rows[0].reportedPlatformSpendPaise).toBe(350000);

    // Owner-only Accounting Export (Manager & Client get 403)
    await expect(generateAccountingExport(handle.db, mgrCtx, {})).rejects.toMatchObject({
      status: 403,
    });
    await expect(generateAccountingExport(handle.db, clientACtx, {})).rejects.toMatchObject({
      status: 403,
    });

    const acct = await generateAccountingExport(handle.db, ownerCtx, {
      from: '2026-12-01',
      to: '2026-12-31',
      ledger: 'all',
    });
    expect(acct.vouchers.length).toBeGreaterThanOrEqual(3);
    expect(acct.csv).toContain('Sales Invoice');
    expect(acct.csv).toContain('Receipt');
    expect(acct.csv).toContain('Expense / Payout');
    expect(acct.csv).toContain('29999.00');

    // Formula neutralization check on expense vendor name if injected
    await createExpense(handle.db, ownerCtx, {
      category: 'other',
      expenseScope: 'company_overhead',
      amountPaise: 50000,
      expenseDate: '2026-12-06',
      paidTo: '=HYPERLINK("http://evil","Click")',
      mode: 'cash',
      initialStatus: 'paid',
    });
    const safeAcct = await generateAccountingExport(handle.db, ownerCtx, { ledger: 'expenses' });
    expect(safeAcct.csv).toContain("\"'=HYPERLINK");

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'accounting_export.generated')).toBe(true);
  });
});
