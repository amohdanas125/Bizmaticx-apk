import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { createAdSnapshot, listAdSnapshots } from '@/modules/ads-accounting/service';
import { AD_PLATFORMS } from '@/modules/ads-accounting/types';
import { CreateAdSnapshotSchema } from '@/modules/ads-accounting/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const QuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  platform: z.enum(AD_PLATFORMS).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const url = new URL(request.url);
    const parsed = QuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      platform: url.searchParams.get('platform') ?? undefined,
      from: url.searchParams.get('from') ?? undefined,
      to: url.searchParams.get('to') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const items = await listAdSnapshots(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateAdSnapshotSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid ad snapshot payload', parsed.error.flatten());
    }

    const created = await createAdSnapshot(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
