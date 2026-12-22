import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createInvoice, listInvoices } from '@/modules/billing-payments/service';
import { INVOICE_STATUSES } from '@/modules/billing-payments/types';
import { CreateInvoiceSchema } from '@/modules/billing-payments/validators';
import { dispatchIssuedInvoiceNotification } from '@/modules/messaging-automation/dunning';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  status: z.enum(INVOICE_STATUSES).optional(),
  pendingApprovalOnly: z.enum(['true', 'false']).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      pendingApprovalOnly: url.searchParams.get('pendingApprovalOnly') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const items = await listInvoices(getDb(), ctx, {
      clientId: parsed.data.clientId,
      status: parsed.data.status,
      pendingApprovalOnly: parsed.data.pendingApprovalOnly === 'true',
    });
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid invoice payload', parsed.error.flatten());
    }

    const created = await createInvoice(getDb(), ctx, {
      ...parsed.data,
      contractId: parsed.data.contractId || null,
    });
    await dispatchIssuedInvoiceNotification(getDb(), {
      invoiceId: created.id,
      invoiceNo: created.invoiceNo,
      clientId: created.clientId,
      status: created.status,
      dueDate: created.dueDate,
      outstandingPaise: created.outstandingPaise,
      actorUserId: ctx.userId,
    }).catch(() => {});
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
