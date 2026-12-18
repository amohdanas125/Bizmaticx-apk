import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getExecutiveAnalytics } from '@/modules/advanced-analytics/service';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const QuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(12).default(6),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const parsed = QuerySchema.safeParse({
      months: url.searchParams.get('months') ?? 6,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid months parameter');
    }

    const report = await getExecutiveAnalytics(getDb(), ctx, parsed.data.months);
    return Response.json({ data: report });
  } catch (error) {
    return handleRouteError(error);
  }
}
