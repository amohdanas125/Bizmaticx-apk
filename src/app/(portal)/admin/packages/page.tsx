import { redirect } from 'next/navigation';
import { PackagesManager } from '@/components/admin/PackagesManager';
import { getDb } from '@/db';
import {
  listContractRequests,
  listContracts,
  listPackages,
} from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function AdminPackagesPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [packagesList, pendingContracts, requestsList] = await Promise.all([
    listPackages(db, ctx),
    listContracts(db, ctx, { pendingApprovalOnly: true }),
    listContractRequests(db, ctx),
  ]);

  const serializedPackages = packagesList.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    durationDays: p.durationDays,
    templatePricePaise: p.templatePricePaise,
    adManagementFeePaise: p.adManagementFeePaise,
    includedAdBudgetPaise: p.includedAdBudgetPaise,
    platformsJson: p.platformsJson,
    defaultDeliverablesJson: p.defaultDeliverablesJson,
    exclusions: p.exclusions,
    paymentSchedule: p.paymentSchedule,
    version: p.version,
    active: p.active,
  }));

  const serializedPending = pendingContracts.map((c) => ({
    ...c,
    approvedAt: c.approvedAt ? c.approvedAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }));

  const serializedRequests = requestsList.map((r) => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Packages & Owner Approvals</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage Owner package templates, approve pending client contracts, and review client
          renewal/add-on requests.
        </p>
      </div>
      <PackagesManager
        initialPackages={serializedPackages}
        initialPendingContracts={serializedPending}
        initialRequests={serializedRequests}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
