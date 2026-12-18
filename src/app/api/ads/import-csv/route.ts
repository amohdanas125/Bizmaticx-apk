import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { importAdSnapshotsFromCsv } from '@/modules/ads-accounting/service';
import { ImportAdsCsvSchema } from '@/modules/ads-accounting/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const contentType = request.headers.get('content-type') || '';

    let payload: unknown = null;
    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const fileEntry = formData.get('file');
      if (!(fileEntry instanceof File)) {
        return apiError(422, 'VALIDATION_ERROR', 'CSV file is required');
      }
      if (fileEntry.size > 2 * 1024 * 1024) {
        return apiError(422, 'VALIDATION_ERROR', 'CSV file must be under 2 MB');
      }
      const csvContent = await fileEntry.text();
      payload = {
        clientId: formData.get('clientId'),
        platform: formData.get('platform'),
        csvContent,
        defaultStartDate: formData.get('defaultStartDate') || undefined,
        defaultEndDate: formData.get('defaultEndDate') || undefined,
      };
    } else {
      payload = await request.json().catch(() => null);
    }

    const parsed = ImportAdsCsvSchema.safeParse(payload);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid CSV import request', parsed.error.flatten());
    }

    const created = await importAdSnapshotsFromCsv(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
