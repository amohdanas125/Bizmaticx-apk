import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getAgingReport } from '@/modules/billing-payments/service';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const asOf = new URL(request.url).searchParams.get('asOf') ?? undefined;
    const report = await getAgingReport(getDb(), ctx, asOf);
    return Response.json({ data: report });
  } catch (error) {
    return handleRouteError(error);
  }
}
