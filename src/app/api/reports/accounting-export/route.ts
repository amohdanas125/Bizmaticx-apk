import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { generateAccountingExport } from '@/modules/ads-accounting/service';
import { AccountingExportQuerySchema } from '@/modules/ads-accounting/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin']);
    const url = new URL(request.url);
    const parsed = AccountingExportQuerySchema.safeParse({
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
      ledger: url.searchParams.get('ledger') ?? undefined,
      format: url.searchParams.get('format') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid export parameters', parsed.error.flatten());
    }

    const result = await generateAccountingExport(getDb(), ctx, parsed.data);

    if (parsed.data.format === 'json') {
      return Response.json({ data: result.vouchers });
    }

    const filename = `bizmaticx-accounting-${parsed.data.ledger}-${parsed.data.from ?? 'all'}-to-${parsed.data.to ?? 'all'}.csv`;
    return new Response(result.csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
