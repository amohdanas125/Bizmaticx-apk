import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { applyTaskTemplate } from '@/modules/operations-shoots/service';
import { ApplyTaskTemplateSchema } from '@/modules/operations-shoots/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid template ID');

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid template ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = ApplyTaskTemplateSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid template apply payload', parsed.error.flatten());
    }

    const tasks = await applyTaskTemplate(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: tasks }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
