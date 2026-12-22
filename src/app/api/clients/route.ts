import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { attachClientBillingSnapshots } from '@/modules/billing-payments/service';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createClient, listClients } from '@/modules/clients-packages/service';
import { CLIENT_STATUSES } from '@/modules/clients-packages/types';
import { CreateClientSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(CLIENT_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee']);
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      page: url.searchParams.get('page') ?? undefined,
      pageSize: url.searchParams.get('pageSize') ?? undefined,
      status: url.searchParams.get('status') ?? undefined,
      search: url.searchParams.get('search') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const db = getDb();
    const result = await listClients(db, ctx, parsed.data);
    const enriched = await attachClientBillingSnapshots(db, ctx, result.items);
    return Response.json({ data: enriched, pagination: result.pagination });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateClientSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid client data', parsed.error.flatten());
    }

    const created = await createClient(getDb(), ctx, {
      ...parsed.data,
      email: parsed.data.email || null,
      ownerUserId: parsed.data.ownerUserId || null,
    });
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
