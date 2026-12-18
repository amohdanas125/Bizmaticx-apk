import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { clearSessionCookie, getServerAuthContext } from '@/modules/identity-access/auth-server';
import { logoutSession } from '@/modules/identity-access/service';

export const runtime = 'nodejs';

export async function POST() {
  try {
    const ctx = await getServerAuthContext();
    if (ctx) {
      await logoutSession(getDb(), ctx.sessionId);
    }
    await clearSessionCookie();
    return Response.json({ data: { loggedOut: true } });
  } catch (error) {
    return handleRouteError(error);
  }
}
