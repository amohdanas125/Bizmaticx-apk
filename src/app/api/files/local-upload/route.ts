import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getStorageProvider } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';
import { uploadLocalAssetWithToken } from '@/modules/work-storage/service';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const formData = await request.formData();
    const uploadToken = formData.get('uploadToken');
    const fileEntry = formData.get('file');

    if (typeof uploadToken !== 'string' || !uploadToken.trim()) {
      return apiError(422, 'VALIDATION_ERROR', 'Upload token is required');
    }
    if (!(fileEntry instanceof File)) {
      return apiError(422, 'VALIDATION_ERROR', 'File is required');
    }

    const buffer = Buffer.from(await fileEntry.arrayBuffer());
    const stored = await uploadLocalAssetWithToken(
      getDb(),
      ctx,
      getStorageProvider(),
      uploadToken.trim(),
      buffer,
      fileEntry.type,
    );

    return Response.json({ data: stored }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
