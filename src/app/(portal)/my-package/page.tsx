import { redirect } from 'next/navigation';
import { MyPackageView } from '@/components/client/MyPackageView';
import { getDb } from '@/db';
import { getClientPackageView } from '@/modules/clients-packages/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function MyPackagePage() {
  const ctx = await requirePortalAuth();
  if (ctx.role !== 'client') {
    redirect('/dashboard');
  }

  const view = await getClientPackageView(getDb(), ctx);

  const serializedContract = view.activeContract
    ? {
        ...view.activeContract,
        approvedAt: view.activeContract.approvedAt
          ? view.activeContract.approvedAt.toISOString()
          : null,
        createdAt: view.activeContract.createdAt.toISOString(),
        updatedAt: view.activeContract.updatedAt.toISOString(),
      }
    : null;

  const serializedRequests = view.requests.map((r) => ({
    id: r.id,
    requestType: r.requestType,
    details: r.details,
    status: r.status,
    reviewNotes: r.reviewNotes,
    createdAt: r.createdAt.toISOString(),
  }));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">My Package & Services</h1>
        <p className="mt-1 text-sm text-slate-600">
          View your agreed agency package, deliverable usage, and submit add-on or renewal requests.
        </p>
      </div>
      <MyPackageView
        businessName={view.client.businessName}
        activeContract={serializedContract}
        initialRequests={serializedRequests}
      />
    </div>
  );
}
