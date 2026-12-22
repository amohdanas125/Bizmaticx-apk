import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { z } from 'zod';
import { ClientDetailView } from '@/components/admin/ClientDetailView';
import { getDb } from '@/db';
import { AppError } from '@/lib/api-error';
import { attachClientBillingSnapshots } from '@/modules/billing-payments/service';
import { getClientDetail, listPackages } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listUsersByAdmin } from '@/modules/identity-access/service';

export const dynamic = 'force-dynamic';

export default async function ClientDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const ctx = await requirePortalAuth();
  if (ctx.role === 'client') {
    redirect('/my-package');
  }

  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    notFound();
  }

  const db = getDb();
  let detail: Awaited<ReturnType<typeof getClientDetail>>;
  try {
    detail = await getClientDetail(db, ctx, id);
  } catch (err) {
    if (err instanceof AppError && (err.status === 403 || err.status === 404)) {
      redirect('/admin/clients');
    }
    throw err;
  }

  const canManage = ctx.role === 'super_admin' || ctx.role === 'admin_manager';

  const [packagesList, usersList] = canManage
    ? await Promise.all([
        listPackages(db, ctx, { activeOnly: true }),
        listUsersByAdmin(db, ctx),
      ])
    : [[], []];

  const [enrichedClient] = await attachClientBillingSnapshots(db, ctx, [detail.client]);

  const serializedClient = {
    ...enrichedClient,
    createdAt: detail.client.createdAt.toISOString(),
    updatedAt: detail.client.updatedAt.toISOString(),
  };

  const serializedContracts = detail.contracts.map((c) => ({
    ...c,
    approvedAt: c.approvedAt ? c.approvedAt.toISOString() : null,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  }));

  const availableStaff = usersList
    .filter((u) => u.role === 'employee' || (ctx.role === 'super_admin' && u.role === 'admin_manager'))
    .map((u) => ({ id: u.id, name: u.name, username: u.username, role: u.role }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center gap-3">
        <Link
          href="/admin/clients"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{detail.client.businessName}</h1>
          <p className="text-xs text-slate-500">Client ID: {detail.client.id}</p>
        </div>
      </div>

      <ClientDetailView
        client={serializedClient}
        initialContracts={serializedContracts}
        assignedStaff={detail.assignedStaff}
        clientLogins={detail.clientLogins}
        availablePackages={packagesList}
        availableStaff={availableStaff}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
