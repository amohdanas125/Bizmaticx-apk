import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getNotificationFeed } from '@/modules/support-notifications/service';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const feed = await getNotificationFeed(getDb(), ctx);
    return Response.json({ data: feed });
  } catch (error) {
    return handleRouteError(error);
  }
}
