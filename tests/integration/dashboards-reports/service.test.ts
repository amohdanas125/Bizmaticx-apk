import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import { auditLogs } from '@/db/schema';
import { createInvoice, recordPayment } from '@/modules/billing-payments/service';
import {
  assignClientUser,
  assignContractToClient,
  createClient,
  listPackages,
} from '@/modules/clients-packages/service';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import { createExpense, reviewExpenseApproval } from '@/modules/expenses-ledger/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import {
  createProject,
  createWorkItem,
  updateWorkItem,
} from '@/modules/work-storage/service';
import {
  exportAgencyReport,
  getAgencyFinancialReport,
  getClientMonthlyReport,
  getClientProfitabilityReport,
} from '@/modules/dashboards-reports/service';

describe('dashboards-reports/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

  async function setupScenario() {
    await seedOwnerAccount(handle.db, {
      name: 'Owner User',
      email: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerLogin = await loginWithCredentials(handle.db, {
      identifier: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerCtx = (await authenticateSessionToken(handle.db, ownerLogin.rawToken))!;

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Manager Alpha',
      username: 'mgr_alpha',
      role: 'admin_manager',
      temporaryPassword: 'TempManager!2026',
    });
    const mgrLogin = await loginWithCredentials(handle.db, {
      identifier: 'mgr_alpha',
      password: 'TempManager!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, mgrLogin.rawToken))!,
      { currentPassword: 'TempManager!2026', newPassword: 'ManagerReady!2026' },
    );
    const mgrCtx = (await authenticateSessionToken(handle.db, mgrLogin.rawToken))!;

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Editor Staff',
      username: 'emp_staff',
      role: 'employee',
      temporaryPassword: 'TempEmp!2026',
    });
    const empLogin = await loginWithCredentials(handle.db, {
      identifier: 'emp_staff',
      password: 'TempEmp!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, empLogin.rawToken))!,
      { currentPassword: 'TempEmp!2026', newPassword: 'EmpReady!2026' },
    );
    const empCtx = (await authenticateSessionToken(handle.db, empLogin.rawToken))!;

    await seedDefaultPackages(handle.db, ownerCtx.userId);
    const pkgs = await listPackages(handle.db, ownerCtx);
    const dominatePkg = pkgs.find((p) => p.name === 'Dominate')!;

    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Fitness',
      contactName: 'Rahul',
      phone: '9800004001',
      status: 'active',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Beta Salon',
      contactName: 'Neha',
      phone: '9800004002',
      status: 'active',
    });

    await assignClientUser(handle.db, ownerCtx, clientA.id, mgrCtx.userId);

    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Rahul Client',
      username: 'client_alpha',
      role: 'client',
      clientId: clientA.id,
      temporaryPassword: 'TempClientA!2026',
    });
    const clientALogin = await loginWithCredentials(handle.db, {
      identifier: 'client_alpha',
      password: 'TempClientA!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, clientALogin.rawToken))!,
      { currentPassword: 'TempClientA!2026', newPassword: 'ClientAReady!2026' },
    );
    const clientACtx = (await authenticateSessionToken(handle.db, clientALogin.rawToken))!;

    // Contract + Invoice + Partial Payment for Client A
    const contractA = await assignContractToClient(handle.db, ownerCtx, {
      clientId: clientA.id,
      packageId: dominatePkg.id,
      startDate: '2026-12-01',
    });

    const invA = await createInvoice(handle.db, ownerCtx, {
      clientId: clientA.id,
      contractId: contractA.id,
      issueDate: '2026-12-02',
      dueDate: '2026-12-10',
      discountPaise: 0,
      lineItems: [
        { description: 'Dominate Agency Fee', itemType: 'package_fee', quantity: 1, unitPricePaise: 2499900 },
        { description: 'Meta Ad Budget', itemType: 'ad_budget_passthrough', quantity: 1, unitPricePaise: 500000 },
      ],
    });

    await recordPayment(handle.db, ownerCtx, {
      clientId: clientA.id,
      invoiceId: invA.id,
      amountPaise: 2000000,
      paidAt: '2026-12-03',
      mode: 'upi',
      reference: 'UTR-RPT-001',
    });

    // Invoice + Full Payment for Client B (unassigned to mgrCtx)
    const invB = await createInvoice(handle.db, ownerCtx, {
      clientId: clientB.id,
      issueDate: '2026-12-02',
      dueDate: '2026-12-10',
      discountPaise: 0,
      lineItems: [{ description: 'Ignite Dec', itemType: 'package_fee', quantity: 1, unitPricePaise: 1299900 }],
    });
    await recordPayment(handle.db, ownerCtx, {
      clientId: clientB.id,
      invoiceId: invB.id,
      amountPaise: 1299900,
      paidAt: '2026-12-04',
      mode: 'bank_transfer',
      reference: 'UTR-RPT-002',
    });

    // Expenses: 1 Owner salary (INR 5,000), 1 Client A Ad Spend (INR 5,000), 1 Client A freelancer shoot (INR 2,000)
    await createExpense(handle.db, ownerCtx, {
      category: 'salaries',
      expenseScope: 'company_overhead',
      amountPaise: 500000,
      expenseDate: '2026-12-05',
      paidTo: 'Team Payroll',
      mode: 'bank_transfer',
      initialStatus: 'paid',
    });

    await createExpense(handle.db, ownerCtx, {
      category: 'advertising',
      expenseScope: 'client_included_ad_spend',
      clientId: clientA.id,
      amountPaise: 500000,
      expenseDate: '2026-12-05',
      paidTo: 'Meta Ads',
      mode: 'card',
      initialStatus: 'paid',
    });

    const freelancerExp = await createExpense(handle.db, mgrCtx, {
      category: 'freelancers',
      expenseScope: 'company_overhead',
      clientId: clientA.id,
      amountPaise: 200000,
      expenseDate: '2026-12-06',
      paidTo: 'Video Editor',
      mode: 'upi',
    });
    await reviewExpenseApproval(handle.db, ownerCtx, freelancerExp.id, {
      decision: 'mark_paid',
      paidAt: '2026-12-06',
    });

    const projA = await createProject(handle.db, mgrCtx, {
      clientId: clientA.id,
      name: 'Dec Reels',
      startDate: '2026-12-01',
    });
    const reelA = await createWorkItem(handle.db, mgrCtx, {
      projectId: projA.id,
      title: 'Reel #1 Launch',
      contentType: 'reel',
      dueDate: '2026-12-15',
    });
    await updateWorkItem(handle.db, ownerCtx, reelA.id, {
      stage: 'published',
      publishDate: '2026-12-10',
    });

    return { ownerCtx, mgrCtx, empCtx, clientACtx, clientA, clientB };
  }

  it('computes accurate Owner vs scoped non-salary Manager financial reports & client profitability', async () => {
    const { ownerCtx, mgrCtx, empCtx, clientACtx, clientA } = await setupScenario();

    // Employees & Clients are blocked from agency finance reports
    await expect(
      getAgencyFinancialReport(handle.db, empCtx, { fromDate: '2026-12-01', toDate: '2026-12-31' }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      getAgencyFinancialReport(handle.db, clientACtx, {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Owner report includes both Client A & Client B AND salaries (INR 5,000 + INR 2,000 = INR 7,000 overhead)
    const ownerRpt = await getAgencyFinancialReport(handle.db, ownerCtx, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    expect(ownerRpt.includesSalaries).toBe(true);
    expect(ownerRpt.billedPaise).toBe(2999900 + 1299900);
    expect(ownerRpt.collectedPaise).toBe(2000000 + 1299900);
    expect(ownerRpt.liveOutstandingPaise).toBe(999900);
    expect(ownerRpt.clientIncludedAdSpendPaidPaise).toBe(500000);
    expect(ownerRpt.overheadPaidPaise).toBe(700000);
    // Operating profit = 32,99,900 - 5,00,000 - 7,00,000 = 20,99,900 paise
    expect(ownerRpt.estimatedOperatingProfitPaise).toBe(2099900);
    expect(ownerRpt.cashFlow.cashInflowPaise).toBe(3299900);
    expect(ownerRpt.cashFlow.cashOutflowPaise).toBe(1200000);

    // Manager report is scoped strictly to Client A AND excludes salaries
    const mgrRpt = await getAgencyFinancialReport(handle.db, mgrCtx, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    expect(mgrRpt.includesSalaries).toBe(false);
    expect(mgrRpt.billedPaise).toBe(2999900);
    expect(mgrRpt.collectedPaise).toBe(2000000);
    expect(mgrRpt.overheadPaidPaise).toBe(200000);
    expect(mgrRpt.expenseByCategoryPaise.salaries).toBe(0);

    // Client profitability scoped for Manager shows only Client A
    const mgrClients = await getClientProfitabilityReport(handle.db, mgrCtx, {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    expect(mgrClients.map((c) => c.clientId)).toEqual([clientA.id]);
    expect(mgrClients[0].directCostPaidPaise).toBe(200000);
    expect(mgrClients[0].clientIncludedAdSpendPaidPaise).toBe(500000);
    // Client A contribution: 20,00,000 - 5,00,000 - 2,00,000 = 13,00,000 paise
    expect(mgrClients[0].netContributionReceivedBasisPaise).toBe(1300000);

    // Exports are strictly Owner-only and write audit logs
    await expect(
      exportAgencyReport(handle.db, mgrCtx, {
        format: 'csv',
        dataset: 'summary',
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      }),
    ).rejects.toMatchObject({ status: 403 });

    const csvExport = await exportAgencyReport(handle.db, ownerCtx, {
      format: 'csv',
      dataset: 'summary',
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    expect(csvExport.contentType).toContain('text/csv');
    expect(String(csvExport.body)).toContain('Estimated Operating Profit');

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'report.exported')).toBe(true);
  });

  it('builds tenant-isolated Client Monthly Report for assigned client only', async () => {
    const { ownerCtx, clientACtx, clientA } = await setupScenario();

    // Non-client roles blocked from /api/client/reports service
    await expect(
      getClientMonthlyReport(handle.db, ownerCtx, '2026-12'),
    ).rejects.toMatchObject({ status: 403 });

    const monthly = await getClientMonthlyReport(handle.db, clientACtx, '2026-12');
    expect(monthly.client.id).toBe(clientA.id);
    expect(monthly.activeContract?.packageName).toBe('Dominate');
    expect(monthly.billingMetrics.billedInMonthPaise).toBe(2999900);
    expect(monthly.billingMetrics.paidInMonthPaise).toBe(2000000);
    expect(monthly.billingMetrics.totalLiveOutstandingPaise).toBe(999900);
    expect(monthly.workItemsInMonth.length).toBe(1);
    expect(monthly.workItemsInMonth[0].stage).toBe('published');
  });
});
