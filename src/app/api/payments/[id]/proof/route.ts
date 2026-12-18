import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getStorageProvider } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getPaymentById } from '@/modules/billing-payments/service';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid payment ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid payment ID');
    }

    const payment = await getPaymentById(getDb(), ctx, idParsed.data);
    if (!payment.proofStorageKey) {
      return apiError(404, 'NOT_FOUND', 'No proof attachment exists for this payment');
    }

    const storage = getStorageProvider();
    const signedUrl = await storage.getSignedDownloadUrl(payment.proofStorageKey, 300);
    if (signedUrl) {
      return Response.redirect(signedUrl, 302);
    }

    const fileBuf = await storage.getObjectBuffer(payment.proofStorageKey);
    const filename = (payment.proofFilename || 'payment-proof').replace(/[^a-zA-Z0-9._-]/g, '_');

    return new Response(new Uint8Array(fileBuf), {
      status: 200,
      headers: {
        'Content-Type': payment.proofMimeType || 'application/octet-stream',
        'Content-Disposition': `inline; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
