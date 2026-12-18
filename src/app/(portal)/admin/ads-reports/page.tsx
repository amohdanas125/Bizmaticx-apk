import { redirect } from 'next/navigation';
import { AdsAccountingManager } from '@/components/admin/AdsAccountingManager';
import { getDb } from '@/db';
import {
  getAdSpendReconciliation,
  listAdSnapshots,
} from '@/modules/ads-accounting/service';
import { listClients } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function AdminAdsReportsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [snapshots, reconciliation, clientsRes] = await Promise.all([
    listAdSnapshots(db, ctx),
    getAdSpendReconciliation(db, ctx),
    listClients(db, ctx, { pageSize: 100 }),
  ]);

  const serializedSnapshots = snapshots.map((s) => ({
    ...s,
    lastUpdatedAt: s.lastUpdatedAt.toISOString(),
    createdAt: s.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Ads Analytics & Accounting Exports</h1>
        <p className="mt-1 text-sm text-slate-600">
          Import Meta/Google Ads CSV snapshots, separate Agency Fee vs Actual Ad Spend, and export
          Tally/Zoho Books accounting ledgers.
        </p>
      </div>

      <AdsAccountingManager
        initialSnapshots={serializedSnapshots}
        initialReconciliation={reconciliation.rows}
        disclaimer={reconciliation.disclaimer}
        clients={clientsRes.items.map((c) => ({ id: c.id, businessName: c.businessName }))}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
