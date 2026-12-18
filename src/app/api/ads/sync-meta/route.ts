import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { syncMetaAdSnapshots } from '@/modules/ads-accounting/service';
import { MetaSyncSchema } from '@/modules/ads-accounting/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = MetaSyncSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid Meta sync request', parsed.error.flatten());
    }

    const synced = await syncMetaAdSnapshots(getDb(), ctx, parsed.data);
    return Response.json({ data: synced }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
