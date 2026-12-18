import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { extractRequestMeta, setSessionCookie } from '@/modules/identity-access/auth-server';
import { loginWithCredentials } from '@/modules/identity-access/service';
import { LoginSchema } from '@/modules/identity-access/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid login request', parsed.error.flatten());
    }

    const meta = await extractRequestMeta();
    const result = await loginWithCredentials(getDb(), parsed.data, meta);
    await setSessionCookie(result.rawToken, result.expiresAt);

    return Response.json({
      data: {
        status: result.status,
        user: result.user,
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
