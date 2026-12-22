import { redirect } from 'next/navigation';
import { ClientsManager } from '@/components/admin/ClientsManager';
import { getDb } from '@/db';
import { attachClientBillingSnapshots } from '@/modules/billing-payments/service';
import { listClients, listContracts } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function AdminClientsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role === 'client') {
    redirect('/my-package');
  }

  const db = getDb();
  const canSeeFinance = ctx.role === 'super_admin' || ctx.role === 'admin_manager';
  const [res, contractsList] = await Promise.all([
    listClients(db, ctx, { pageSize: 50 }),
    canSeeFinance ? listContracts(db, ctx) : Promise.resolve([]),
  ]);

  const enriched = await attachClientBillingSnapshots(db, ctx, res.items);
  const serialized = enriched.map((c) => ({
    ...c,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }));

  const tierTotals = new Map<string, number>();
  for (const ct of contractsList) {
    if (ct.approvalStatus !== 'approved' || ct.lifecycleStatus !== 'active') continue;
    const lower = ct.packageName.toLowerCase();
    const tierKey = lower.includes('dominate')
      ? 'Dominate'
      : lower.includes('elevate')
        ? 'Elevate'
        : lower.includes('ignite')
          ? 'Ignite'
          : 'Custom';
    tierTotals.set(tierKey, (tierTotals.get(tierKey) ?? 0) + ct.netPricePaise);
  }

  const tierBreakdown = Array.from(tierTotals.entries()).map(([label, valuePaise]) => ({
    label,
    valuePaise,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Clients Directory</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage client businesses, staff assignments, retainers, and automated payment reminders.
        </p>
      </div>
      <ClientsManager
        initialClients={serialized}
        currentUserRole={ctx.role}
        initialTierBreakdown={tierBreakdown}
      />
    </div>
  );
}
