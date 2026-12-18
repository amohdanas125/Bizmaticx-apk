import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { runAutomationRules } from '@/modules/advanced-analytics/service';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function POST() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const summary = await runAutomationRules(getDb(), ctx);
    return Response.json({ data: summary });
  } catch (error) {
    return handleRouteError(error);
  }
}
