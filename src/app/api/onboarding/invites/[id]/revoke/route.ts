import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { revokeOnboardingInvite } from '@/modules/client-onboarding/service';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid invite ID');

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid invite ID');
    }

    const updated = await revokeOnboardingInvite(getDb(), ctx, idParsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
