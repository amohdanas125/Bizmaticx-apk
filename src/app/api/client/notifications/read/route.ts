import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { markClientNotificationsRead } from '@/modules/billing-payments/service';

export const runtime = 'nodejs';

export async function POST() {
  try {
    const ctx = await requireRole(['client']);
    await markClientNotificationsRead(getDb(), ctx);
    return Response.json({ data: { markedRead: true } });
  } catch (error) {
    return handleRouteError(error);
  }
}
