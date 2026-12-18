import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getClientById } from '@/modules/clients-packages/service';
import { generateInvoicePdf } from '@/modules/billing-payments/pdf';
import { getInvoiceById, listRecordedPaymentsByInvoiceId } from '@/modules/billing-payments/service';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid invoice ID');

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid invoice ID');
    }

    const url = new URL(request.url);
    const isPreview = url.searchParams.get('preview') === '1';

    const db = getDb();
    const invoice = await getInvoiceById(db, ctx, idParsed.data);
    const [client, appliedPayments] = await Promise.all([
      getClientById(db, ctx, invoice.clientId),
      listRecordedPaymentsByInvoiceId(db, invoice.id),
    ]);

    const pdfBytes = await generateInvoicePdf({
      invoice,
      clientName: client.businessName,
      clientAddress: client.billingAddress,
      clientPhone: client.phone,
      appliedPayments,
    });

    const disposition = isPreview ? 'inline' : 'attachment';
    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${disposition}; filename="${invoice.invoiceNo}.pdf"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
