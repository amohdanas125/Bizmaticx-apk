import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import {
  createAutomationRule,
  listAutomationRules,
} from '@/modules/advanced-analytics/service';
import { CreateAutomationRuleSchema } from '@/modules/advanced-analytics/validators';
import { requireRole } from '@/modules/identity-access/auth-server';

export const runtime = 'nodejs';

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager']);
    const rules = await listAutomationRules(getDb(), ctx);
    return Response.json({ data: rules });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin']);
    const body = await request.json().catch(() => null);
    const parsed = CreateAutomationRuleSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid automation rule payload', parsed.error.flatten());
    }

    const created = await createAutomationRule(getDb(), ctx, parsed.data);
    return Response.json({ data: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
