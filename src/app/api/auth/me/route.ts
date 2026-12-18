import { handleRouteError } from '@/lib/api-error';
import { requireAuth } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireAuth();
    return Response.json({ data: { user: ctx } });
  } catch (error) {
    return handleRouteError(error);
  }
}
