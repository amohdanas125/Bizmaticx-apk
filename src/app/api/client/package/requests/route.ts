import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createClientContractRequest } from '@/modules/clients-packages/service';
import { CreateContractRequestSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['client']);
    const body = await request.json().catch(() => null);
    const parsed = CreateContractRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid contract request payload', parsed.error.flatten());
    }

    const created = await createClientContractRequest(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
