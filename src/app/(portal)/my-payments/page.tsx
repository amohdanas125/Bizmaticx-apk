import { redirect } from 'next/navigation';
import { MyPaymentsView } from '@/components/client/MyPaymentsView';
import { getDb } from '@/db';
import { getClientBillingPortalView } from '@/modules/billing-payments/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listGatewayOrders } from '@/modules/payment-gateway/service';

export const dynamic = 'force-dynamic';

export default async function MyPaymentsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'client') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [view, gatewayOrders] = await Promise.all([
    getClientBillingPortalView(db, ctx),
    listGatewayOrders(db, ctx),
  ]);

  const serializedInvoices = view.invoices.map((i) => ({
    ...i,
    approvedAt: i.approvedAt ? i.approvedAt.toISOString() : null,
    lastRemindedAt: i.lastRemindedAt ? i.lastRemindedAt.toISOString() : null,
    createdAt: i.createdAt.toISOString(),
    updatedAt: i.updatedAt.toISOString(),
  }));

  const serializedPayments = view.payments.map((p) => ({
    ...p,
    createdAt: p.createdAt.toISOString(),
  }));

  const serializedNotifications = view.notifications.map((n) => ({
    ...n,
    readAt: n.readAt ? n.readAt.toISOString() : null,
    createdAt: n.createdAt.toISOString(),
  }));

  const serializedGatewayOrders = gatewayOrders.map((o) => ({
    ...o,
    paidAt: o.paidAt ? o.paidAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Payments & Invoices</h1>
        <p className="mt-1 text-sm text-slate-600">
          Track your Non-GST invoices, partial payments, outstanding balance, and download receipts.
        </p>
      </div>
      <MyPaymentsView
        totalBilledPaise={view.totalBilledPaise}
        totalPaidPaise={view.totalPaidPaise}
        outstandingPaise={view.outstandingPaise}
        nextDueDate={view.nextDueDate}
        invoices={serializedInvoices}
        payments={serializedPayments}
        initialNotifications={serializedNotifications}
        initialGatewayOrders={serializedGatewayOrders}
      />
    </div>
  );
}
