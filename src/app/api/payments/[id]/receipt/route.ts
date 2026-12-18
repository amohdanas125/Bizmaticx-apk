import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getClientById } from '@/modules/clients-packages/service';
import { generatePaymentReceiptPdf } from '@/modules/billing-payments/pdf';
import { getInvoiceById, getPaymentById } from '@/modules/billing-payments/service';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid payment ID');

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid payment ID');
    }

    const url = new URL(request.url);
    const isPreview = url.searchParams.get('preview') === '1';

    const db = getDb();
    const payment = await getPaymentById(db, ctx, idParsed.data);
    const client = await getClientById(db, ctx, payment.clientId);
    const invoice = payment.invoiceId
      ? await getInvoiceById(db, ctx, payment.invoiceId).catch(() => null)
      : null;

    const pdfBytes = await generatePaymentReceiptPdf({
      payment,
      clientName: client.businessName,
      invoiceNo: invoice?.invoiceNo ?? payment.invoiceNo ?? null,
      invoiceOutstandingPaise: invoice ? invoice.outstandingPaise : null,
    });

    const disposition = isPreview ? 'inline' : 'attachment';
    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${disposition}; filename="Receipt-${payment.id.slice(0, 8)}.pdf"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
