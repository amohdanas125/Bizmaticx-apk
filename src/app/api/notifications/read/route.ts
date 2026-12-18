import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { markNotificationsRead } from '@/modules/support-notifications/service';

export const runtime = 'nodejs';

export async function POST() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    await markNotificationsRead(getDb(), ctx);
    return Response.json({ data: { markedRead: true } });
  } catch (error) {
    return handleRouteError(error);
  }
}
