import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { createLead, listLeads } from '@/modules/crm-leads/service';
import { LEAD_STAGES } from '@/modules/crm-leads/types';
import { CreateLeadSchema } from '@/modules/crm-leads/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const ListQuerySchema = z.object({
  stage: z.enum(LEAD_STAGES).optional(),
  search: z.string().trim().max(120).optional(),
  dueOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const parsed = ListQuerySchema.safeParse({
      stage: url.searchParams.get('stage') ?? undefined,
      search: url.searchParams.get('search') ?? undefined,
      dueOnly: url.searchParams.get('dueOnly') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid lead query parameters', parsed.error.flatten());
    }

    const items = await listLeads(getDb(), ctx, parsed.data);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateLeadSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid lead payload', parsed.error.flatten());
    }

    const created = await createLead(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
