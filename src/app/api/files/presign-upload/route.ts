import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getStorageProvider } from '@/lib/storage';
import { requireRole } from '@/modules/identity-access/auth-server';
import { presignFileUpload } from '@/modules/work-storage/service';
import { PresignFileUploadSchema } from '@/modules/work-storage/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = PresignFileUploadSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid presign payload', parsed.error.flatten());
    }

    const result = await presignFileUpload(getDb(), ctx, getStorageProvider(), parsed.data);
    return Response.json({ data: result }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
