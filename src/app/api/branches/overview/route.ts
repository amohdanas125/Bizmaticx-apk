import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getBranchOverviewMetrics } from '@/modules/multi-branch-teams/service';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const rows = await getBranchOverviewMetrics(getDb(), ctx);
    return Response.json({ data: rows });
  } catch (error) {
    return handleRouteError(error);
  }
}
