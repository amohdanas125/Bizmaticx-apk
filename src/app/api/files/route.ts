import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireReadyAuth } from '@/modules/identity-access/auth-server';
import { listFiles } from '@/modules/work-storage/service';
import { FILE_FOLDERS } from '@/modules/work-storage/types';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  folder: z.enum(FILE_FOLDERS).optional(),
  projectId: z.string().uuid().optional(),
  workItemId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireReadyAuth();
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      folder: url.searchParams.get('folder') ?? undefined,
      projectId: url.searchParams.get('projectId') ?? undefined,
      workItemId: url.searchParams.get('workItemId') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const items = await listFiles(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}
