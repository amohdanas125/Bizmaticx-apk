import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { auditLogs, notifications } from '@/db/schema';
import {
  createAutomationRule,
  getExecutiveAnalytics,
  runAutomationRules,
  seedDefaultAutomationRules,
} from '@/modules/advanced-analytics/service';
import { createInvoice, recordPayment } from '@/modules/billing-payments/service';
import { addDaysIso, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { seedDefaultPackages } from '@/modules/clients-packages/seed-packages';
import { assignContractToClient, createClient } from '@/modules/clients-packages/service';
import { createLead } from '@/modules/crm-leads/service';
import { createExpense } from '@/modules/expenses-ledger/service';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import { assignEntityToBranch, createBranch } from '@/modules/multi-branch-teams/service';
import { createTask } from '@/modules/operations-shoots/service';
import { createProject } from '@/modules/work-storage/service';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';

describe('advanced-analytics/service (PGlite PostgreSQL)', () => {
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
    await seedDefaultAutomationRules(handle.db, owner.id);

    const oLogin = await loginWithCredentials(handle.db, {
      identifier: 'owner@bizmaticx.com',
      password: 'OwnerPassword!2026',
    });
    const ownerCtx = (await authenticateSessionToken(handle.db, oLogin.rawToken))!;

    async function mkUser(role: 'admin_manager' | 'employee', username: string) {
      await createUserByAdmin(handle.db, ownerCtx, {
        name: username,
        username,
        role,
        temporaryPassword: 'TempUser!2026',
      });
      const login = await loginWithCredentials(handle.db, {
        identifier: username,
        password: 'TempUser!2026',
      });
      await changePassword(
        handle.db,
        (await authenticateSessionToken(handle.db, login.rawToken))!,
        { currentPassword: 'TempUser!2026', newPassword: 'ReadyUser!2026' },
      );
      return (await authenticateSessionToken(handle.db, login.rawToken))!;
    }

    const mgrBranchA = await mkUser('admin_manager', 'mgr_exec_a');
    const empCtx = await mkUser('employee', 'emp_exec');
    return { ownerCtx, mgrBranchA, empCtx };
  }

  it('computes branch-scoped executive analytics without salary leaks and runs idempotent automation digests', async () => {
    const { ownerCtx, mgrBranchA, empCtx } = await setupActors();

    // Employee blocked (403); Manager blocked from creating automation rules (403)
    await expect(getExecutiveAnalytics(handle.db, empCtx)).rejects.toMatchObject({ status: 403 });
    await expect(
      createAutomationRule(handle.db, mgrBranchA, {
        name: 'Rogue Rule',
        ruleType: 'invoice_overdue_digest',
        daysThreshold: 2,
      }),
    ).rejects.toMatchObject({ status: 403 });

    const bA = await createBranch(handle.db, ownerCtx, {
      name: 'Branch Alpha',
      code: 'ALP-1',
      city: 'Bengaluru',
    });
    const bB = await createBranch(handle.db, ownerCtx, {
      name: 'Branch Beta',
      code: 'BET-1',
      city: 'Chennai',
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'user',
      branchId: bA.id,
      targetId: mgrBranchA.userId,
    });

    const today = getIstTodayIso();
    const clientA = await createClient(handle.db, ownerCtx, {
      businessName: 'Alpha Tech',
      contactName: 'Ravi',
      phone: '9800001111',
    });
    const clientB = await createClient(handle.db, ownerCtx, {
      businessName: 'Beta Retail',
      contactName: 'Sita',
      phone: '9800002222',
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'client',
      branchId: bA.id,
      targetId: clientA.id,
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'client',
      branchId: bB.id,
      targetId: clientB.id,
    });

    // Salary expense hidden from Manager + Client B revenue isolated from Manager A
    await createExpense(handle.db, ownerCtx, {
      category: 'salaries',
      expenseScope: 'company_overhead',
      amountPaise: 5000000,
      expenseDate: today,
      paidTo: 'Team Payroll',
      mode: 'bank_transfer',
      initialStatus: 'paid',
    });
    const invB = await createInvoice(handle.db, ownerCtx, {
      clientId: clientB.id,
      issueDate: today,
      dueDate: addDaysIso(today, 5),
      discountPaise: 0,
      lineItems: [
        { description: 'Dominate', itemType: 'package_fee', quantity: 1, unitPricePaise: 2999900 },
      ],
    });
    await recordPayment(handle.db, ownerCtx, {
      clientId: clientB.id,
      invoiceId: invB.id,
      amountPaise: 2999900,
      paidAt: today,
      mode: 'upi',
      reference: 'UTR_EXEC_B',
    });

    // Triggers inside Branch A: expiring contract, overdue invoice, stale lead, overdue task
    await assignContractToClient(handle.db, ownerCtx, {
      clientId: clientA.id,
      packageName: 'Ignite',
      agreedPricePaise: 1299900,
      durationDays: 30,
      startDate: addDaysIso(today, -27),
      endDate: addDaysIso(today, 3),
    });
    await createInvoice(handle.db, ownerCtx, {
      clientId: clientA.id,
      issueDate: addDaysIso(today, -10),
      dueDate: addDaysIso(today, -3),
      discountPaise: 0,
      lineItems: [
        { description: 'Ignite Overdue', itemType: 'package_fee', quantity: 1, unitPricePaise: 1299900 },
      ],
    });
    const leadA = await createLead(handle.db, ownerCtx, {
      businessName: 'Alpha Lead',
      contactName: 'Deepak',
      phone: '9800003333',
      followUpDate: addDaysIso(today, -2),
    });
    await assignEntityToBranch(handle.db, ownerCtx, {
      entityType: 'lead',
      branchId: bA.id,
      targetId: leadA.id,
    });
    const projA = await createProject(handle.db, ownerCtx, {
      clientId: clientA.id,
      name: 'Alpha Launch',
      startDate: today,
    });
    await createTask(handle.db, ownerCtx, {
      projectId: projA.id,
      title: 'Deliver Hook Reels',
      startDate: addDaysIso(today, -5),
      dueDate: addDaysIso(today, -2),
    });

    const ownerReport = await getExecutiveAnalytics(handle.db, ownerCtx, 6);
    expect(ownerReport.includesSalaries).toBe(true);
    expect(ownerReport.monthlyTrend.length).toBe(6);
    expect(ownerReport.branches.length).toBe(2);
    expect(ownerReport.renewals.expiringWithin30DaysCount).toBe(1);
    expect(ownerReport.sla.overdueTasks).toBe(1);

    const currentMonthOwner = ownerReport.monthlyTrend[ownerReport.monthlyTrend.length - 1];
    expect(currentMonthOwner.collectedPaise).toBe(2999900);
    expect(currentMonthOwner.expensesPaidPaise).toBe(5000000);

    // Manager Branch A sees ONLY Branch A (0 collected from B, 0 salaries, 1 branch!)
    const mgrReport = await getExecutiveAnalytics(handle.db, mgrBranchA, 6);
    expect(mgrReport.includesSalaries).toBe(false);
    expect(mgrReport.branches.length).toBe(1);
    expect(mgrReport.branches[0].branchId).toBe(bA.id);
    const currentMonthMgr = mgrReport.monthlyTrend[mgrReport.monthlyTrend.length - 1];
    expect(currentMonthMgr.collectedPaise).toBe(0);
    expect(currentMonthMgr.expensesPaidPaise).toBe(0);

    // Automation Run creates notifications + reminder drafts and avoids same-day spam on rerun
    const run1 = await runAutomationRules(handle.db, mgrBranchA);
    expect(run1.rulesEvaluated).toBe(4);
    expect(run1.notificationsCreated).toBe(4);
    expect(run1.reminderDraftsGenerated).toBeGreaterThanOrEqual(2);

    const run2 = await runAutomationRules(handle.db, mgrBranchA);
    expect(run2.notificationsCreated).toBe(0);
    expect(run2.reminderDraftsGenerated).toBe(0);

    const mgrNotifs = await handle.db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, mgrBranchA.userId));
    expect(mgrNotifs.length).toBe(4);

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'automation.executed')).toBe(true);
  });
});
