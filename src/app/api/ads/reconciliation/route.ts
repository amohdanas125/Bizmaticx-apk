import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getAdSpendReconciliation } from '@/modules/ads-accounting/service';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const QuerySchema = z.object({
  clientId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const url = new URL(request.url);
    const parsed = QuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid clientId parameter');
    }

    const summary = await getAdSpendReconciliation(getDb(), ctx, parsed.data);
    return Response.json({ data: summary });
  } catch (error) {
    return handleRouteError(error);
  }
}
