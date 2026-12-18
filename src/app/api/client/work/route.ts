import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getClientWorkPortalView } from '@/modules/work-storage/service';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['client']);
    const data = await getClientWorkPortalView(getDb(), ctx);
    return Response.json({ data });
  } catch (error) {
    return handleRouteError(error);
  }
}
