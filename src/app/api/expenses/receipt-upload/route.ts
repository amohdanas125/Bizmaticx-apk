import { apiError, handleRouteError } from '@/lib/api-error';
import { buildSafeObjectKey, getStorageProvider, validateProofUpload } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const formData = await request.formData();
    const fileEntry = formData.get('file');

    if (!(fileEntry instanceof File)) {
      return apiError(422, 'VALIDATION_ERROR', 'Receipt file is required');
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const mimeType = validateProofUpload(buffer, fileEntry.type || 'application/octet-stream');
    const key = buildSafeObjectKey('expense-receipts', ctx.userId, fileEntry.name || 'receipt');

    const storage = getStorageProvider();
    await storage.putObject({
      key,
      body: buffer,
      contentType: mimeType,
    });

    return Response.json(
      {
        data: {
          receiptStorageKey: key,
          receiptFilename: fileEntry.name || 'receipt',
          receiptMimeType: mimeType,
          storageKind: storage.kind,
        },
      },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
}
