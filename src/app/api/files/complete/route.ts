import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getStorageProvider } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';
import { completeFileUpload } from '@/modules/work-storage/service';
import { CompleteFileUploadSchema } from '@/modules/work-storage/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CompleteFileUploadSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid upload completion payload', parsed.error.flatten());
    }

    const created = await completeFileUpload(
      getDb(),
      ctx,
      getStorageProvider(),
      parsed.data.uploadToken,
    );
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
