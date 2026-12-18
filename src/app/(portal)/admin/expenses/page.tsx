import { redirect } from 'next/navigation';
import { ExpensesManager } from '@/components/admin/ExpensesManager';
import { getDb } from '@/db';
import { listClients } from '@/modules/clients-packages/service';
import { getExpenseSummary, listExpenses } from '@/modules/expenses-ledger/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function AdminExpensesPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [expensesList, summary, clientsRes] = await Promise.all([
    listExpenses(db, ctx),
    getExpenseSummary(db, ctx),
    listClients(db, ctx, { pageSize: 100 }),
  ]);

  const serialized = expensesList.map((e) => ({
    ...e,
    submittedAt: e.submittedAt ? e.submittedAt.toISOString() : null,
    approvedAt: e.approvedAt ? e.approvedAt.toISOString() : null,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
  }));

  const clientOptions = clientsRes.items.map((c) => ({
    id: c.id,
    businessName: c.businessName,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Company Expenses & Vendor Payouts</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track agency overhead separately from client reimbursable costs and bundled ad spend.
        </p>
      </div>
      <ExpensesManager
        initialExpenses={serialized}
        initialSummary={summary}
        clients={clientOptions}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
