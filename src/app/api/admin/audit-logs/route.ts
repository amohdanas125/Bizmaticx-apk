import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { listAuditLogs } from '@/modules/identity-access/service';

export const runtime = 'nodejs';

const QuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  entityType: z.string().trim().min(1).max(60).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin']);
    const url = new URL(request.url);
    const parsed = QuerySchema.safeParse({
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
      entityType: url.searchParams.get('entityType') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const result = await listAuditLogs(getDb(), ctx, parsed.data);
    return Response.json({ data: result.items, pagination: result.pagination });
  } catch (error) {
    return handleRouteError(error);
  }
}
