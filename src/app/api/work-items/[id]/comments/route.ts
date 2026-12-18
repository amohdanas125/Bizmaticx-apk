import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireReadyAuth } from '@/modules/identity-access/auth-server';
import { addWorkComment, listWorkComments } from '@/modules/work-storage/service';
import { AddWorkCommentSchema } from '@/modules/work-storage/validators';

export const runtime = 'nodejs';

const UuidSchema = z.string().uuid('Invalid work item ID');

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireReadyAuth();
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid work item ID');
    }

    const comments = await listWorkComments(getDb(), ctx, idParsed.data);
    return Response.json({ data: comments });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireReadyAuth();
    const { id } = await context.params;
    const idParsed = UuidSchema.safeParse(id);
    if (!idParsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid work item ID');
    }

    const body = await request.json().catch(() => null);
    const parsed = AddWorkCommentSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid comment payload', parsed.error.flatten());
    }

    const result = await addWorkComment(getDb(), ctx, idParsed.data, parsed.data);
    return Response.json({ data: result }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
