import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getClientBillingPortalView } from '@/modules/billing-payments/service';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['client']);
    const data = await getClientBillingPortalView(getDb(), ctx);
    return Response.json({ data });
  } catch (error) {
    return handleRouteError(error);
  }
}
