import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { assignContractToClient, listContracts } from '@/modules/clients-packages/service';
import { AssignContractSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

const ListContractsQuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  pendingApprovalOnly: z.enum(['true', 'false']).optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const parsed = ListContractsQuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      pendingApprovalOnly: url.searchParams.get('pendingApprovalOnly') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const items = await listContracts(getDb(), ctx, {
      clientId: parsed.data.clientId,
      pendingApprovalOnly: parsed.data.pendingApprovalOnly === 'true',
    });
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = AssignContractSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid contract payload', parsed.error.flatten());
    }

    const created = await assignContractToClient(getDb(), ctx, {
      ...parsed.data,
      packageId: parsed.data.packageId || null,
      renewalDate: parsed.data.renewalDate === '' ? null : parsed.data.renewalDate,
    });
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
