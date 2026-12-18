import { redirect } from 'next/navigation';
import { AuditLogsViewer } from '@/components/admin/AuditLogsViewer';
import { getDb } from '@/db';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listAuditLogs } from '@/modules/identity-access/service';

export const dynamic = 'force-dynamic';

export default async function AuditLogsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin') {
    redirect('/dashboard');
  }

  const result = await listAuditLogs(getDb(), ctx, { page: 1, pageSize: 25 });
  const serialized = result.items.map((item) => ({
    ...item,
    createdAt: item.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Immutable Audit Logs</h1>
        <p className="mt-1 text-sm text-slate-600">
          Append-only history of logins, account creations, password resets, and permission changes.
        </p>
      </div>
      <AuditLogsViewer
        initialItems={serialized}
        initialTotalPages={result.pagination.totalPages}
      />
    </div>
  );
}
