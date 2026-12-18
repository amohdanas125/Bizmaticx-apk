import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { clientApproveWorkItem } from '@/modules/work-storage/service';
import { ClientApproveWorkSchema } from '@/modules/work-storage/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid work item ID');

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['client']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid work item ID');
    }

    const body = await request.json().catch(() => ({}));
    const parsed = ClientApproveWorkSchema.safeParse(body ?? {});
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid approval payload', parsed.error.flatten());
    }

    const updated = await clientApproveWorkItem(getDb(), ctx, idParsed.data, parsed.data.note);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
