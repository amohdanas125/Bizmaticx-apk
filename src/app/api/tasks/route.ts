import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createTask, listTasks } from '@/modules/operations-shoots/service';
import { TASK_STATUSES } from '@/modules/operations-shoots/types';
import { CreateTaskSchema } from '@/modules/operations-shoots/validators';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  projectId: z.string().uuid().optional(),
  status: z.enum(TASK_STATUSES).optional(),
  overdueOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee']);
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      projectId: url.searchParams.get('projectId') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      overdueOnly: url.searchParams.get('overdueOnly') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid task query parameters', parsed.error.flatten());
    }

    const items = await listTasks(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid task payload', parsed.error.flatten());
    }

    const created = await createTask(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
