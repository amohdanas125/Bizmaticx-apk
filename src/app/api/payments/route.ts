import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { listPayments, recordPayment } from '@/modules/billing-payments/service';
import { RecordPaymentSchema } from '@/modules/billing-payments/validators';

export const runtime = 'nodejs';

const QuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  invoiceId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const parsed = QuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      invoiceId: url.searchParams.get('invoiceId') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const items = await listPayments(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = RecordPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid payment payload', parsed.error.flatten());
    }

    const created = await recordPayment(getDb(), ctx, {
      ...parsed.data,
      invoiceId: parsed.data.invoiceId || null,
    });
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
