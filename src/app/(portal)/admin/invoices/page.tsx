import { redirect } from 'next/navigation';
import { InvoicesManager } from '@/components/admin/InvoicesManager';
import { getDb } from '@/db';
import { listInvoices } from '@/modules/billing-payments/service';
import { listClients, listContracts } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function AdminInvoicesPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [invoicesList, clientsRes, contractsList] = await Promise.all([
    listInvoices(db, ctx),
    listClients(db, ctx, { pageSize: 100 }),
    listContracts(db, ctx),
  ]);

  const serializedInvoices = invoicesList.map((i) => ({
    ...i,
    approvedAt: i.approvedAt ? i.approvedAt.toISOString() : null,
    lastRemindedAt: i.lastRemindedAt ? i.lastRemindedAt.toISOString() : null,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  }));

  const clientOptions = clientsRes.items.map((c) => ({
    id: c.id,
    businessName: c.businessName,
  }));

  const contractOptions = contractsList
    .filter((c) => c.approvalStatus === 'approved')
    .map((c) => ({
      id: c.id,
      clientId: c.clientId,
      packageName: c.packageName,
      netPricePaise: c.netPricePaise,
      includedAdBudgetPaise: c.includedAdBudgetPaise,
    }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Invoices & Receivables</h1>
        <p className="mt-1 text-sm text-slate-600">
          Generate Non-GST invoices, separate included Meta Ad spend, and track balances.
        </p>
      </div>
      <InvoicesManager
        initialInvoices={serializedInvoices}
        clients={clientOptions}
        contracts={contractOptions}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
