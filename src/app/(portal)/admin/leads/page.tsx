import { redirect } from 'next/navigation';
import { LeadsManager } from '@/components/admin/LeadsManager';
import { getDb } from '@/db';
import {
  getCrmSummary,
  listAssignableLeadOwners,
  listLeads,
} from '@/modules/crm-leads/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function AdminLeadsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role === 'client') {
    redirect('/my-package');
  }
  if (ctx.role === 'employee') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [leadsList, summary, owners] = await Promise.all([
    listLeads(db, ctx),
    getCrmSummary(db, ctx),
    listAssignableLeadOwners(db, ctx),
  ]);

  const serialized = leadsList.map((l) => ({
    ...l,
    convertedAt: l.convertedAt ? l.convertedAt.toISOString() : null,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Leads & CRM Pipeline</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track agency inquiries from New to Won and convert closed deals into clients in one click.
        </p>
      </div>

      <LeadsManager
        initialLeads={serialized}
        initialSummary={summary}
        ownerOptions={owners}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
