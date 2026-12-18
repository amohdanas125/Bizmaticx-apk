import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { reviewClientContractRequest } from '@/modules/clients-packages/service';
import { ReviewContractRequestSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid request ID');

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid request ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = ReviewContractRequestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid review payload', parsed.error.flatten());
    }

    const updated = await reviewClientContractRequest(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
