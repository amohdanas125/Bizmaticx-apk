import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createCreditNoteOrRefund, listCreditNotes } from '@/modules/billing-payments/service';
import { CreateCreditNoteSchema } from '@/modules/billing-payments/validators';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const items = await listCreditNotes(getDb(), ctx);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateCreditNoteSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid credit note / refund payload', parsed.error.flatten());
    }

    const created = await createCreditNoteOrRefund(getDb(), ctx, {
      ...parsed.data,
      invoiceId: parsed.data.invoiceId || null,
      paymentId: parsed.data.paymentId || null,
    });
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
