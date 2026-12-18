import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { buildInvoicePayUrl, getOrCreateInvoicePayToken } from '@/modules/billing-payments/pay-token-store';
import { getInvoiceById, updateInvoiceReminderSettings } from '@/modules/billing-payments/service';
import { UpdateInvoiceReminderSettingsSchema } from '@/modules/billing-payments/validators';
import { getClientById } from '@/modules/clients-packages/service';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import { requireRole } from '@/modules/identity-access/auth-server';
import { buildInvoiceWhatsAppShareUrl } from '@/modules/messaging-automation/dunning';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid invoice ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid invoice ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = UpdateInvoiceReminderSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid reminder settings', parsed.error.flatten());
    }

    const updated = await updateInvoiceReminderSettings(getDb(), ctx, idParsed.data, {
      ...parsed.data,
      remindersPausedUntil:
        parsed.data.remindersPausedUntil === '' ? null : parsed.data.remindersPausedUntil,
    });
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid invoice ID');
    }

    const db = getDb();
    const invoice = await getInvoiceById(db, ctx, idParsed.data);
    const client = await getClientById(db, ctx, invoice.clientId);
    const rawToken = await getOrCreateInvoicePayToken(db, invoice.id, invoice.clientId);
    const payUrl = buildInvoicePayUrl(rawToken);
    const waShareUrl = buildInvoiceWhatsAppShareUrl({
      phone: client.phone,
      contactName: client.contactName,
      invoiceNo: invoice.invoiceNo,
      amountFormatted: formatInrFromPaise(invoice.outstandingPaise),
      dueDate: invoice.dueDate,
      payUrl,
    });

    return Response.json({
      data: {
        invoiceId: invoice.id,
        invoiceNo: invoice.invoiceNo,
        payUrl,
        payPath: `/pay/${rawToken}`,
        waShareUrl,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
