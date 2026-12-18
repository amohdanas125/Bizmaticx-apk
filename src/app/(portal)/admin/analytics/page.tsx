import { redirect } from 'next/navigation';
import { ExecutiveAnalyticsManager } from '@/components/admin/ExecutiveAnalyticsManager';
import { getDb } from '@/db';
import {
  getExecutiveAnalytics,
  listAutomationRules,
} from '@/modules/advanced-analytics/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function AdminAnalyticsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [report, rules] = await Promise.all([
    getExecutiveAnalytics(db, ctx, 6),
    listAutomationRules(db, ctx),
  ]);

  const serializedRules = rules.map((r) => ({
    ...r,
    lastRunAt: r.lastRunAt ? r.lastRunAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Executive Analytics & Automation</h1>
        <p className="mt-1 text-sm text-slate-600">
          Multi-month financial trends, CRM conversion funnel, delivery SLAs, branch rankings, and
          automated workflow digests.
        </p>
      </div>

      <ExecutiveAnalyticsManager
        initialReport={report}
        initialRules={serializedRules}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
