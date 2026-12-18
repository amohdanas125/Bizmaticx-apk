import { redirect } from 'next/navigation';
import { RemindersManager } from '@/components/admin/RemindersManager';
import { getDb } from '@/db';
import { listClients } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import {
  listMessageTemplates,
  listReminderDispatches,
} from '@/modules/messaging-automation/service';

export const dynamic = 'force-dynamic';

export default async function AdminRemindersPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [dispatches, templates, clientsRes] = await Promise.all([
    listReminderDispatches(db, ctx),
    listMessageTemplates(db, ctx),
    listClients(db, ctx, { pageSize: 100 }),
  ]);

  const serializedDispatches = dispatches.map((d) => ({
    ...d,
    sentAt: d.sentAt ? d.sentAt.toISOString() : null,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
  }));

  const serializedTemplates = templates.map((t) => ({
    ...t,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">WhatsApp & Email Reminders Queue</h1>
        <p className="mt-1 text-sm text-slate-600">
          Review generated payment due, package renewal, shoot confirmation, and deliverable drafts
          before dispatching.
        </p>
      </div>

      <RemindersManager
        initialDispatches={serializedDispatches}
        initialTemplates={serializedTemplates}
        clients={clientsRes.items.map((c) => ({ id: c.id, businessName: c.businessName }))}
        currentUserRole={ctx.role}
      />
    </div>
  );
}
