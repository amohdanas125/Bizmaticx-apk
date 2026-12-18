import { redirect } from 'next/navigation';
import { BranchesManager } from '@/components/admin/BranchesManager';
import { getDb } from '@/db';
import { listClients } from '@/modules/clients-packages/service';
import { listLeads } from '@/modules/crm-leads/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listUsersByAdmin } from '@/modules/identity-access/service';
import {
  getBranchOverviewMetrics,
  listBranches,
  listBranchUserMemberships,
  listTeams,
} from '@/modules/multi-branch-teams/service';

export const dynamic = 'force-dynamic';

export default async function AdminBranchesPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const isOwner = ctx.role === 'super_admin';

  const [branches, teams, overview, memberships, usersList, clientsRes, leadsList] =
    await Promise.all([
      listBranches(db, ctx),
      listTeams(db, ctx),
      getBranchOverviewMetrics(db, ctx),
      listBranchUserMemberships(db, ctx),
      isOwner ? listUsersByAdmin(db, ctx) : Promise.resolve([]),
      isOwner ? listClients(db, ctx, { pageSize: 100 }) : Promise.resolve({ items: [] }),
      isOwner ? listLeads(db, ctx) : Promise.resolve([]),
    ]);

  const serializedBranches = branches.map((b) => ({
    ...b,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  }));

  const serializedTeams = teams.map((t) => ({
    ...t,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));

  const staffUsers = usersList
    .filter((u) => u.role !== 'client' && u.status === 'active')
    .map((u) => ({ id: u.id, name: u.name, role: u.role }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Branches & Teams</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage multi-city agency branches, functional teams, and branch-scoped assignments.
        </p>
      </div>

      <BranchesManager
        initialBranches={serializedBranches}
        initialTeams={serializedTeams}
        initialOverview={overview}
        initialMemberships={memberships}
        staffUsers={staffUsers}
        clients={clientsRes.items.map((c) => ({ id: c.id, businessName: c.businessName }))}
        leads={leadsList.map((l) => ({ id: l.id, businessName: l.businessName }))}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
