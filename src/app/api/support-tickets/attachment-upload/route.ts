import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { buildSafeObjectKey, getStorageProvider, validateProofUpload } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';
import { resolveScopedSupportClientId } from '@/modules/support-notifications/service';

export const runtime = 'nodejs';

const OptionalUuid = z
  .union([z.string().uuid(), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v && v.trim() !== '' ? v.trim() : null));

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const formData = await request.formData();

    const rawClientId = formData.get('clientId');
    const clientParsed = OptionalUuid.safeParse(typeof rawClientId === 'string' ? rawClientId : null);
    if (!clientParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid clientId');
    }

    const targetClientId = await resolveScopedSupportClientId(getDb(), ctx, clientParsed.data);

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return apiError(422, 'VALIDATION_ERROR', 'Attachment file is required');
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const mimeType = validateProofUpload(buffer, fileEntry.type || 'application/octet-stream');
    const filename = fileEntry.name || 'support-attachment';
    const key = buildSafeObjectKey('support-attachments', targetClientId, filename);

    const storage = getStorageProvider();
    await storage.putObject({
      key,
      body: buffer,
      contentType: mimeType,
    });

    return Response.json(
      {
        data: {
          attachmentStorageKey: key,
          attachmentFilename: filename,
          attachmentMimeType: mimeType,
          storageKind: storage.kind,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
