import { redirect } from 'next/navigation';
import { UsersManager } from '@/components/admin/UsersManager';
import { getDb } from '@/db';
import { listClients } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listUsersByAdmin } from '@/modules/identity-access/service';

export const dynamic = 'force-dynamic';

export default async function AdminUsersPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [users, clientsRes] = await Promise.all([
    listUsersByAdmin(db, ctx),
    listClients(db, ctx, { pageSize: 100 }),
  ]);

  const serialized = users.map((u) => ({
    ...u,
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  }));

  const availableClients = clientsRes.items.map((c) => ({
    id: c.id,
    businessName: c.businessName,
    status: c.status,
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Users & Access Control</h1>
        <p className="mt-1 text-sm text-slate-600">
          Generate invite-only Client and Employee User IDs with one-time temporary passwords.
        </p>
      </div>
      <UsersManager
        initialUsers={serialized}
        availableClients={availableClients}
        currentUserRole={ctx.role}
        currentUserId={ctx.userId}
      />
    </div>
  );
}
