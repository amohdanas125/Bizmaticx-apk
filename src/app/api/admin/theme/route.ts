import { revalidatePath } from 'next/cache';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { extractRequestMeta, requireReadyAuth, requireRole } from '@/modules/identity-access/auth-server';
import { getActiveThemeConfig, updateThemeConfigBySuperAdmin } from '@/modules/theme-settings/service';
import { UpdateThemeSchema } from '@/modules/theme-settings/validators';

export const runtime = 'nodejs';

export async function GET() {
  try {
    await requireReadyAuth();
    const theme = await getActiveThemeConfig(getDb());
    return Response.json({ data: theme });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PUT(request: Request) {
  try {
    const ctx = await requireRole(['super_admin']);
    const body = await request.json().catch(() => null);
    const parsed = UpdateThemeSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid theme colors', parsed.error.flatten());
    }

    const meta = await extractRequestMeta();
    const updated = await updateThemeConfigBySuperAdmin(getDb(), ctx, parsed.data, meta);
    revalidatePath('/', 'layout');
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}
