import { redirect } from 'next/navigation';
import { SupportDeskManager } from '@/components/support/SupportDeskManager';
import { serializeSupportTicket } from '@/components/support/support-labels';
import { getDb } from '@/db';
import { listClients } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listSupportTickets } from '@/modules/support-notifications/service';
import { listAssignableStaff } from '@/modules/work-storage/service';

export const dynamic = 'force-dynamic';

export default async function SupportDeskPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role === 'client') {
    redirect('/my-support');
  }

  const db = getDb();
  const isAdmin = ctx.role === 'super_admin' || ctx.role === 'admin_manager';

  const [tickets, clientsRes, staff] = await Promise.all([
    listSupportTickets(db, ctx),
    isAdmin ? listClients(db, ctx, { pageSize: 100 }) : Promise.resolve({ items: [] }),
    isAdmin ? listAssignableStaff(db, ctx) : Promise.resolve([]),
  ]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Support Desk</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage client tickets, reply threads, internal staff notes, and screenshot attachments.
        </p>
      </div>

      <SupportDeskManager
        initialTickets={tickets.map(serializeSupportTicket)}
        clients={clientsRes.items.map((c) => ({ id: c.id, businessName: c.businessName }))}
        staff={staff.map((u) => ({ id: u.id, name: u.name, role: u.role }))}
        canCreateTicket={isAdmin}
        canTriageTicket={isAdmin}
      />
    </div>
  );
}
