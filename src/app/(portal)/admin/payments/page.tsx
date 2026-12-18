import { redirect } from 'next/navigation';
import { PaymentsManager } from '@/components/admin/PaymentsManager';
import { getDb } from '@/db';
import {
  getAgingReport,
  listInvoices,
  listPayments,
} from '@/modules/billing-payments/service';
import { listProofSubmissions } from '@/modules/billing-payments/pay-links';
import { listClients } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { listGatewayOrders } from '@/modules/payment-gateway/service';

export const dynamic = 'force-dynamic';

export default async function AdminPaymentsPage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'super_admin' && ctx.role !== 'admin_manager') {
    redirect('/dashboard');
  }

  const db = getDb();
  const [
    paymentsList,
    aging,
    clientsRes,
    invoicesList,
    gatewayOrdersList,
    proofSubmissionsList,
  ] = await Promise.all([
    listPayments(db, ctx),
    getAgingReport(db, ctx),
    listClients(db, ctx, { pageSize: 100 }),
    listInvoices(db, ctx),
    listGatewayOrders(db, ctx),
    listProofSubmissions(db, ctx),
  ]);

  const serializedPayments = paymentsList.map((p) => ({
    ...p,
    createdAt: p.createdAt.toISOString(),
  }));

  const serializedGatewayOrders = gatewayOrdersList.map((o) => ({
    ...o,
    paidAt: o.paidAt ? o.paidAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  }));

  const serializedProofs = proofSubmissionsList.map((pr) => ({
    ...pr,
    reviewedAt: pr.reviewedAt ? pr.reviewedAt.toISOString() : null,
    createdAt: pr.createdAt.toISOString(),
  }));

  const clientOptions = clientsRes.items.map((c) => ({
    id: c.id,
    businessName: c.businessName,
  }));

  const openInvoices = invoicesList
    .filter((i) => (i.status === 'issued' || i.status === 'partially_paid') && i.outstandingPaise > 0)
    .map((i) => ({
      id: i.id,
      clientId: i.clientId,
      invoiceNo: i.invoiceNo,
      outstandingPaise: i.outstandingPaise,
    }));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Payments, Proofs & Aging</h1>
        <p className="mt-1 text-sm text-slate-600">
          Record manual payments with proof uploads, review client UTR submissions, and monitor aging.
        </p>
      </div>
      <PaymentsManager
        initialPayments={serializedPayments}
        initialAging={aging}
        clients={clientOptions}
        openInvoices={openInvoices}
        currentUserRole={ctx.role}
        initialGatewayOrders={serializedGatewayOrders}
        initialProofSubmissions={serializedProofs}
      />
    </div>
  );
}
