import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { reviewProofSubmission } from '@/modules/billing-payments/pay-links';
import { ReviewProofSubmissionSchema } from '@/modules/billing-payments/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid proof submission ID');

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid proof submission ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = ReviewProofSubmissionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid review decision', parsed.error.flatten());
    }

    const updated = await reviewProofSubmission(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
