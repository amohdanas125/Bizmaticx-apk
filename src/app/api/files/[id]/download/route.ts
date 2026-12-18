import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getStorageProvider } from '@/lib/storage';
import { requireReadyAuth } from '@/modules/identity-access/auth-server';
import { resolveFileDownload } from '@/modules/work-storage/service';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid file ID');

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireReadyAuth();
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid file ID');
    }

    const file = await resolveFileDownload(getDb(), ctx, idParsed.data);
    const storage = getStorageProvider();
    const signedUrl = await storage.getSignedDownloadUrl(file.storageKey, 300);
    if (signedUrl) {
      return Response.redirect(signedUrl, 302);
    }

    const fileBuf = await storage.getObjectBuffer(file.storageKey);
    const url = new URL(request.url);
    const disposition = url.searchParams.get('download') === '1' ? 'attachment' : 'inline';
    const safeFilename = (file.filename || 'asset').replace(/[^a-zA-Z0-9._-]/g, '_');

    return new Response(new Uint8Array(fileBuf), {
      status: 200,
      headers: {
        'Content-Type': file.mimeType || 'application/octet-stream',
        'Content-Disposition': `${disposition}; filename="${safeFilename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
