import { redirect } from 'next/navigation';
import { MyReportsView } from '@/components/client/MyReportsView';
import { getDb } from '@/db';
import { getClientMonthlyReport } from '@/modules/dashboards-reports/service';
import { listAdSnapshots } from '@/modules/ads-accounting/service';
import { AD_REPORTING_DISCLAIMER } from '@/modules/ads-accounting/types';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function MyReportsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'client') {
    redirect('/admin/reports');
  }

  const db = getDb();
  const [report, adSnapshots] = await Promise.all([
    getClientMonthlyReport(db, ctx),
    listAdSnapshots(db, ctx),
  ]);

  const serializedSnapshots = adSnapshots.map((s) => ({
    ...s,
    lastUpdatedAt: s.lastUpdatedAt.toISOString(),
    createdAt: s.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Monthly Work & Billing Report</h1>
        <p className="mt-1 text-sm text-slate-600">
          Review monthly deliverable progress, payments, and download your summary PDF.
        </p>
      </div>

      <MyReportsView
        initialReport={report}
        adSnapshots={serializedSnapshots}
        adDisclaimer={AD_REPORTING_DISCLAIMER}
      />
    </div>
  );
}
