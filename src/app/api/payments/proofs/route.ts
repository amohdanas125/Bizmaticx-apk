import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { listProofSubmissions } from '@/modules/billing-payments/pay-links';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const statusParam = url.searchParams.get('status');
    const status =
      statusParam === 'pending_review' || statusParam === 'approved' || statusParam === 'rejected'
        ? statusParam
        : undefined;
    const rows = await listProofSubmissions(getDb(), ctx, status);
    return Response.json({ data: rows });
  } catch (error) {
    return handleRouteError(error);
  }
}
