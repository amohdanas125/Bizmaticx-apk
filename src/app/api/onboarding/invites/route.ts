import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import {
  createOnboardingInvite,
  listOnboardingInvites,
} from '@/modules/client-onboarding/service';
import { CreateOnboardingInviteSchema } from '@/modules/client-onboarding/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const items = await listOnboardingInvites(getDb(), ctx);
    return Response.json({ data: items });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const body = await request.json().catch(() => null);
    const parsed = CreateOnboardingInviteSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid onboarding invite payload', parsed.error.flatten());
    }

    const result = await createOnboardingInvite(getDb(), ctx, parsed.data);
    return Response.json({ data: result }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
