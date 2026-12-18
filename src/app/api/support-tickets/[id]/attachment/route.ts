import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getStorageProvider } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';
import { getSupportTicketById } from '@/modules/support-notifications/service';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid ticket ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid ticket ID');
    }

    const ticket = await getSupportTicketById(getDb(), ctx, idParsed.data);
    if (!ticket.attachmentStorageKey) {
      return apiError(404, 'NOT_FOUND', 'No attachment found on this ticket');
    }

    const storage = getStorageProvider();
    const signedUrl = await storage.getSignedDownloadUrl(ticket.attachmentStorageKey, 300);
    if (signedUrl) {
      return Response.redirect(signedUrl, 302);
    }

    const fileBuf = await storage.getObjectBuffer(ticket.attachmentStorageKey);
    const filename = (ticket.attachmentFilename || 'support-attachment').replace(/[^a-zA-Z0-9._-]/g, '_');

    return new Response(new Uint8Array(fileBuf), {
      status: 200,
      headers: {
        'Content-Type': ticket.attachmentMimeType || 'application/octet-stream',
        'Content-Disposition': `inline; filename="${filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
