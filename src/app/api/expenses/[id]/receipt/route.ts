import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getStorageProvider } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getExpenseById } from '@/modules/expenses-ledger/service';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid expense ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid expense ID');
    }

    const expense = await getExpenseById(getDb(), ctx, idParsed.data);
    if (!expense.receiptStorageKey) {
      return apiError(404, 'NOT_FOUND', 'No receipt attached to this expense');
    }

    const storage = getStorageProvider();
    const signedUrl = await storage.getSignedDownloadUrl(expense.receiptStorageKey, 300);
    if (signedUrl) {
      return Response.redirect(signedUrl, 302);
    }

    const fileBuf = await storage.getObjectBuffer(expense.receiptStorageKey);
    const filename = (expense.receiptFilename || 'expense-receipt').replace(/[^a-zA-Z0-9._-]/g, '_');

    return new Response(new Uint8Array(fileBuf), {
      status: 200,
      headers: {
        'Content-Type': expense.receiptMimeType || 'application/octet-stream',
        'Content-Disposition': `inline; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
