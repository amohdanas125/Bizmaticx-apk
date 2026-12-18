import { redirect } from 'next/navigation';
import { OnboardingManager } from '@/components/admin/OnboardingManager';
import { getDb } from '@/db';
import { listOnboardingInvites } from '@/modules/client-onboarding/service';
import { listPackages } from '@/modules/clients-packages/service';
import { listLeads } from '@/modules/crm-leads/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listBranches } from '@/modules/multi-branch-teams/service';

export const dynamic = 'force-dynamic';

export default async function AdminOnboardingPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [invites, leadsList, branches, pkgs] = await Promise.all([
    listOnboardingInvites(db, ctx),
    listLeads(db, ctx),
    listBranches(db, ctx),
    listPackages(db, ctx),
  ]);

  const serializedInvites = invites.map((i) => ({
    ...i,
    expiresAt: i.expiresAt.toISOString(),
    completedAt: i.completedAt ? i.completedAt.toISOString() : null,
    createdAt: i.createdAt.toISOString(),
  }));

  const convertibleLeads = leadsList
    .filter((l) => !l.convertedClientId && l.stage !== 'lost')
    .map((l) => ({
      id: l.id,
      businessName: l.businessName,
      contactName: l.contactName,
      phone: l.phone,
      email: l.email,
    }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Client Self-Service Onboarding</h1>
        <p className="mt-1 text-sm text-slate-600">
          Issue single-use invite links so clients enter brand briefs, GSTIN, package preferences,
          and portal passwords directly.
        </p>
      </div>

      <OnboardingManager
        initialInvites={serializedInvites}
        leads={convertibleLeads}
        branches={branches.map((b) => ({ id: b.id, name: b.name }))}
        packages={pkgs.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name }))}
      />
    </div>
  );
}
