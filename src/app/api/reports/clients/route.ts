import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getClientProfitabilityReport } from '@/modules/dashboards-reports/service';
import { DateRangeQuerySchema } from '@/modules/dashboards-reports/validators';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const parsed = DateRangeQuerySchema.safeParse({
      fromDate: url.searchParams.get('fromDate') ?? undefined,
      toDate: url.searchParams.get('toDate') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid date range', parsed.error.flatten());
    }

    const rows = await getClientProfitabilityReport(getDb(), ctx, parsed.data);
    return Response.json({ data: rows });
  } catch (error) {
    return handleRouteError(error);
  }
}
