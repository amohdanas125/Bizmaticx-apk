import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { exportAgencyReport } from '@/modules/dashboards-reports/service';
import { ExportQuerySchema } from '@/modules/dashboards-reports/validators';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin']);
    const url = new URL(request.url);
    const parsed = ExportQuerySchema.safeParse({
      format: url.searchParams.get('format') ?? undefined,
      dataset: url.searchParams.get('dataset') ?? undefined,
      fromDate: url.searchParams.get('fromDate') ?? undefined,
      toDate: url.searchParams.get('toDate') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid export parameters', parsed.error.flatten());
    }

    const exported = await exportAgencyReport(getDb(), ctx, parsed.data);
    const body =
      typeof exported.body === 'string'
        ? exported.body
        : new Uint8Array(exported.body);

    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': exported.contentType,
        'Content-Disposition': `attachment; filename="${exported.filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
