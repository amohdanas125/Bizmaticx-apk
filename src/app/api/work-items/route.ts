import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireReadyAuth, requireRole } from '@/modules/identity-access/auth-server';
import { createWorkItem, listWorkItems } from '@/modules/work-storage/service';
import { WORK_STAGES } from '@/modules/work-storage/types';
import { CreateWorkItemSchema } from '@/modules/work-storage/validators';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  stage: z.enum(WORK_STAGES).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireReadyAuth();
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      projectId: url.searchParams.get('projectId') ?? undefined,
      stage: url.searchParams.get('stage') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const items = await listWorkItems(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateWorkItemSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid work item payload', parsed.error.flatten());
    }

    const created = await createWorkItem(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
