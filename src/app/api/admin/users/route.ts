import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createUserByAdmin, listUsersByAdmin } from '@/modules/identity-access/service';
import { CreateUserSchema } from '@/modules/identity-access/validators';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const items = await listUsersByAdmin(getDb(), ctx);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateUserSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid user data', parsed.error.flatten());
    }

    const { email, clientId, temporaryPassword, ...rest } = parsed.data;
    const created = await createUserByAdmin(getDb(), ctx, {
      ...rest,
      email: email || null,
      clientId: clientId || null,
      temporaryPassword: temporaryPassword || undefined,
    });

    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
