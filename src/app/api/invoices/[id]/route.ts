import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getInvoiceById } from '@/modules/billing-payments/service';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid invoice ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid invoice ID');
    }

    const invoice = await getInvoiceById(getDb(), ctx, idParsed.data);
    return Response.json({ data: invoice });
  } catch (error) {
    return handleRouteError(error);
  }
}
