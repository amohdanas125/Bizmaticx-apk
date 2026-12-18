import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getTeamWorkload } from '@/modules/operations-shoots/service';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const data = await getTeamWorkload(getDb(), ctx);
    return Response.json({ data });
  } catch (error) {
    return handleRouteError(error);
  }
}
