import { redirect } from 'next/navigation';
import { ReportsDashboard } from '@/components/admin/ReportsDashboard';
import { getDb } from '@/db';
import {
  getAgencyFinancialReport,
  getClientProfitabilityReport,
} from '@/modules/dashboards-reports/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function AdminReportsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role === 'client') {
    redirect('/my-reports');
  }
  if (ctx.role === 'employee') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [summary, clientRows] = await Promise.all([
    getAgencyFinancialReport(db, ctx),
    getClientProfitabilityReport(db, ctx),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Financial & Profitability Reports</h1>
        <p className="mt-1 text-sm text-slate-600">
          Monthly P&L (Received Cash Basis), cash-flow breakdown, client contribution, and exports.
        </p>
      </div>

      <ReportsDashboard
        initialSummary={summary}
        initialClients={clientRows}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
