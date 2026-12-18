import { redirect } from 'next/navigation';
import { MySupportView } from '@/components/client/MySupportView';
import { serializeSupportTicket } from '@/components/support/support-labels';
import { getDb } from '@/db';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listSupportTickets } from '@/modules/support-notifications/service';

export const dynamic = 'force-dynamic';

export default async function MySupportPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'client') {
    redirect('/support');
  }

  const tickets = await listSupportTickets(getDb(), ctx);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Support & Help Desk</h1>
        <p className="mt-1 text-sm text-slate-600">
          Open support requests with screenshots or PDFs and chat directly with your account team.
        </p>
      </div>

      <MySupportView initialTickets={tickets.map(serializeSupportTicket)} />
    </div>
  );
}
