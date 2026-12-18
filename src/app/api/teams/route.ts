import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createTeam, listTeams } from '@/modules/multi-branch-teams/service';
import { CreateTeamSchema } from '@/modules/multi-branch-teams/validators';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const url = new URL(request.url);
    const branchId = url.searchParams.get('branchId') ?? undefined;
    if (branchId && !z.string().uuid().safeParse(branchId).success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid branchId parameter');
    }

    const items = await listTeams(getDb(), ctx, branchId);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin']);
    const body = await request.json().catch(() => null);
    const parsed = CreateTeamSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid team payload', parsed.error.flatten());
    }

    const created = await createTeam(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
