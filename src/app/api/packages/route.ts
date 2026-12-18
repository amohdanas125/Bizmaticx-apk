import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createPackageTemplate, listPackages } from '@/modules/clients-packages/service';
import { CreatePackageSchema } from '@/modules/clients-packages/validators';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const activeOnly = new URL(request.url).searchParams.get('activeOnly') === 'true';
    const items = await listPackages(getDb(), ctx, { activeOnly });
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin']);
    const body = await request.json().catch(() => null);
    const parsed = CreatePackageSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid package template payload', parsed.error.flatten());
    }

    const created = await createPackageTemplate(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
