import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { cancelInvoice } from '@/modules/billing-payments/service';
import { CancelInvoiceSchema } from '@/modules/billing-payments/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid invoice ID');

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid invoice ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = CancelInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid cancellation payload', parsed.error.flatten());
    }

    const updated = await cancelInvoice(getDb(), ctx, idParsed.data, parsed.data.reason);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
