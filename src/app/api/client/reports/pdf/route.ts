import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { exportClientMonthlyPdf } from '@/modules/dashboards-reports/service';
import { MonthQuerySchema } from '@/modules/dashboards-reports/validators';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['client']);
    const url = new URL(request.url);
    const parsed = MonthQuerySchema.safeParse({
      month: url.searchParams.get('month') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid month query (use YYYY-MM)', parsed.error.flatten());
    }

    const pdf = await exportClientMonthlyPdf(getDb(), ctx, parsed.data.month);
    return new Response(new Uint8Array(pdf.body), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${pdf.filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
