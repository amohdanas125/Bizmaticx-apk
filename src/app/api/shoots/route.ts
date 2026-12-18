import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireReadyAuth, requireRole } from '@/modules/identity-access/auth-server';
import { createShoot, listShoots } from '@/modules/operations-shoots/service';
import { SHOOT_STATUSES } from '@/modules/operations-shoots/types';
import { CreateShootSchema } from '@/modules/operations-shoots/validators';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  status: z.enum(SHOOT_STATUSES).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireReadyAuth();
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid shoot query parameters', parsed.error.flatten());
    }

    const items = await listShoots(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateShootSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid shoot payload', parsed.error.flatten());
    }

    const created = await createShoot(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
