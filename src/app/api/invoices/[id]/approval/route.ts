import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { reviewInvoiceApproval } from '@/modules/billing-payments/service';
import { InvoiceApprovalSchema } from '@/modules/billing-payments/validators';
import { dispatchIssuedInvoiceNotification } from '@/modules/messaging-automation/dunning';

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
    const parsed = InvoiceApprovalSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid approval payload', parsed.error.flatten());
    }

    const updated = await reviewInvoiceApproval(getDb(), ctx, idParsed.data, parsed.data);
    await dispatchIssuedInvoiceNotification(getDb(), {
      invoiceId: updated.id,
      invoiceNo: updated.invoiceNo,
      clientId: updated.clientId,
      status: updated.status,
      dueDate: updated.dueDate,
      outstandingPaise: updated.outstandingPaise,
      actorUserId: ctx.userId,
    }).catch(() => {});
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
