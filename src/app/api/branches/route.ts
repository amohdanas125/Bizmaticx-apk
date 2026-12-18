import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createBranch, listBranches } from '@/modules/multi-branch-teams/service';
import { CreateBranchSchema } from '@/modules/multi-branch-teams/validators';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const items = await listBranches(getDb(), ctx);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin']);
    const body = await request.json().catch(() => null);
    const parsed = CreateBranchSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid branch payload', parsed.error.flatten());
    }

    const created = await createBranch(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
