import { redirect } from 'next/navigation';
import { ClientsManager } from '@/components/admin/ClientsManager';
import { getDb } from '@/db';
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

  const activeContracts = contractsList.filter(
    (c) => c.approvalStatus === 'approved' && c.lifecycleStatus === 'active',
  );

  const clientValueMap = new Map<string, { packageName: string; netPricePaise: number }>();
  const tierTotals = new Map<string, number>();

  for (const ct of activeContracts) {
    const prev = clientValueMap.get(ct.clientId);
    clientValueMap.set(ct.clientId, {
      packageName: prev ? `${prev.packageName} + ${ct.packageName}` : ct.packageName,
      netPricePaise: (prev?.netPricePaise ?? 0) + ct.netPricePaise,
    });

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

  const serialized = res.items.map((c) => {
    const activeInfo = clientValueMap.get(c.id);
    return {
      ...c,
      activePackageName: activeInfo?.packageName ?? null,
      activeContractValuePaise: activeInfo?.netPricePaise ?? 0,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    };
  });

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
