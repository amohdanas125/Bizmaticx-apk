import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  loginWithCredentials,
  seedOwnerAccount,
} from '@/modules/identity-access/service';
import { assignClientUser, createClient } from '@/modules/clients-packages/service';
import {
  createExpense,
  generateNextRecurringExpense,
  getExpenseById,
  getExpenseSummary,
  listExpenses,
  reviewExpenseApproval,
  submitExpense,
} from '@/modules/expenses-ledger/service';
import { auditLogs } from '@/db/schema';

describe('expenses-ledger/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

  async function setupActors() {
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
      name: 'Manager Ops',
      username: 'mgr_ops',
      role: 'admin_manager',
      temporaryPassword: 'TempManager!2026',
    });
    const mgrLogin = await loginWithCredentials(handle.db, {
      identifier: 'mgr_ops',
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

    const client = await createClient(handle.db, ownerCtx, {
      businessName: 'Dominate Client',
      contactName: 'Owner',
      phone: '9800002001',
      status: 'active',
    });
    await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Client Login',
      username: 'client_exp_test',
      role: 'client',
      clientId: client.id,
      temporaryPassword: 'TempClient!2026',
    });
    const clientLogin = await loginWithCredentials(handle.db, {
      identifier: 'client_exp_test',
      password: 'TempClient!2026',
    });
    await changePassword(
      handle.db,
      (await authenticateSessionToken(handle.db, clientLogin.rawToken))!,
      { currentPassword: 'TempClient!2026', newPassword: 'ClientReady!2026' },
    );
    const clientCtx = (await authenticateSessionToken(handle.db, clientLogin.rawToken))!;

    return { ownerCtx, mgrCtx, empCtx, clientCtx, clientId: client.id };
  }

  it('blocks employees and clients, hides salaries from managers, and allows manager freelancer submissions', async () => {
    const { ownerCtx, mgrCtx, empCtx, clientCtx } = await setupActors();

    // Employees and clients have zero access
    await expect(listExpenses(handle.db, empCtx)).rejects.toMatchObject({ status: 403 });
    await expect(listExpenses(handle.db, clientCtx)).rejects.toMatchObject({ status: 403 });
    await expect(getExpenseSummary(handle.db, empCtx)).rejects.toMatchObject({ status: 403 });

    // Manager cannot create salaries
    await expect(
      createExpense(handle.db, mgrCtx, {
        category: 'salaries',
        expenseScope: 'company_overhead',
        amountPaise: 2_500_000,
        expenseDate: '2026-12-01',
        paidTo: 'Staff Member',
        mode: 'bank_transfer',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Owner creates salary -> hidden from Manager
    const salary = await createExpense(handle.db, ownerCtx, {
      category: 'salaries',
      expenseScope: 'company_overhead',
      amountPaise: 2_500_000,
      expenseDate: '2026-12-01',
      paidTo: 'Lead Video Editor',
      mode: 'bank_transfer',
      initialStatus: 'paid',
    });
    expect(salary.approvalStatus).toBe('paid');
    await expect(getExpenseById(handle.db, mgrCtx, salary.id)).rejects.toMatchObject({ status: 403 });

    // Manager can draft and submit freelancers expense -> Owner approves and marks paid
    const freelancerDraft = await createExpense(handle.db, mgrCtx, {
      category: 'freelancers',
      expenseScope: 'company_overhead',
      amountPaise: 400_000,
      expenseDate: '2026-12-05',
      paidTo: 'Freelance Cinematographer',
      mode: 'upi',
      initialStatus: 'draft',
    });
    expect(freelancerDraft.approvalStatus).toBe('draft');

    const submitted = await submitExpense(handle.db, mgrCtx, freelancerDraft.id);
    expect(submitted.approvalStatus).toBe('submitted');

    // Manager cannot self-approve
    await expect(
      reviewExpenseApproval(handle.db, mgrCtx, submitted.id, { decision: 'approve' }),
    ).rejects.toMatchObject({ status: 403 });

    const approved = await reviewExpenseApproval(handle.db, ownerCtx, submitted.id, {
      decision: 'approve',
    });
    expect(approved.approvalStatus).toBe('approved');

    const paid = await reviewExpenseApproval(handle.db, ownerCtx, approved.id, {
      decision: 'mark_paid',
      paidAt: '2026-12-06',
      reference: 'UPI-FREE-01',
    });
    expect(paid.approvalStatus).toBe('paid');
    expect(paid.paidAt).toBe('2026-12-06');

    // Manager list excludes salaries but shows freelancer expense
    const mgrList = await listExpenses(handle.db, mgrCtx);
    expect(mgrList.map((e) => e.id)).toEqual([paid.id]);
  });

  it('strictly separates overhead, client reimbursable, and Dominate included ad spend, and generates recurring expenses', async () => {
    const { ownerCtx, mgrCtx, clientId } = await setupActors();

    // Unassigned manager cannot record client-scoped expense
    await expect(
      createExpense(handle.db, mgrCtx, {
        category: 'camera_shoot',
        expenseScope: 'client_reimbursable',
        clientId,
        amountPaise: 150_000,
        expenseDate: '2026-12-07',
        paidTo: 'Studio Rental',
        mode: 'upi',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Assign manager to client
    await assignClientUser(handle.db, ownerCtx, clientId, mgrCtx.userId);

    const reimbursable = await createExpense(handle.db, mgrCtx, {
      category: 'camera_shoot',
      expenseScope: 'client_reimbursable',
      clientId,
      amountPaise: 150_000,
      expenseDate: '2026-12-07',
      paidTo: 'Studio Props Vendor',
      mode: 'upi',
      initialStatus: 'submitted',
    });
    await reviewExpenseApproval(handle.db, ownerCtx, reimbursable.id, {
      decision: 'mark_paid',
      paidAt: '2026-12-07',
    });

    // Owner records Dominate ₹5,000 Meta ad spend
    await createExpense(handle.db, ownerCtx, {
      category: 'advertising',
      expenseScope: 'client_included_ad_spend',
      clientId,
      amountPaise: 500_000,
      expenseDate: '2026-12-08',
      paidTo: 'Meta Platforms Ireland',
      mode: 'card',
      initialStatus: 'paid',
    });

    // Recurring monthly software subscription
    const recurring = await createExpense(handle.db, ownerCtx, {
      category: 'software',
      expenseScope: 'company_overhead',
      amountPaise: 200_000,
      expenseDate: '2026-12-01',
      paidTo: 'Adobe Creative Cloud',
      mode: 'card',
      isRecurring: true,
      recurrenceInterval: 'monthly',
      nextDueDate: '2027-01-01',
      initialStatus: 'paid',
    });

    const summary = await getExpenseSummary(handle.db, ownerCtx);
    expect(summary.overheadPaidPaise).toBe(200_000);
    expect(summary.clientReimbursablePaidPaise).toBe(150_000);
    expect(summary.clientIncludedAdSpendPaidPaise).toBe(500_000);

    // Generate next recurring entry -> created in 'submitted' status, template nextDueDate advances
    const nextEntry = await generateNextRecurringExpense(handle.db, ownerCtx, recurring.id);
    expect(nextEntry.approvalStatus).toBe('submitted');
    expect(nextEntry.expenseDate).toBe('2027-01-01');

    const updatedTemplate = await getExpenseById(handle.db, ownerCtx, recurring.id);
    expect(updatedTemplate.nextDueDate).toBe('2027-02-01');

    const logs = await handle.db.select().from(auditLogs);
    expect(logs.some((l) => l.action === 'expense.recurring_generated')).toBe(true);
  });
});
