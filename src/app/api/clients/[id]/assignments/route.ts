import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { assignClientUser, removeClientUserAssignment } from '@/modules/clients-packages/service';
import { AssignClientUserSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid client ID');

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid client ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = AssignClientUserSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid staff assignment payload', parsed.error.flatten());
    }

    await assignClientUser(getDb(), ctx, idParsed.data, parsed.data.userId);
    return Response.json({ data: { assigned: true } }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid client ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = AssignClientUserSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid staff unassignment payload', parsed.error.flatten());
    }

    await removeClientUserAssignment(getDb(), ctx, idParsed.data, parsed.data.userId);
    return Response.json({ data: { removed: true } });
  } catch (error) {
    return handleRouteError(error);
  }
}
