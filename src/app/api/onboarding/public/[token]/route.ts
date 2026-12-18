import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import {
  getPublicOnboardingPreview,
  submitPublicOnboarding,
} from '@/modules/client-onboarding/service';
import { SubmitPublicOnboardingSchema } from '@/modules/client-onboarding/validators';

export const runtime = 'nodejs';

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const preview = await getPublicOnboardingPreview(getDb(), token);
    return Response.json({ data: preview });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = SubmitPublicOnboardingSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid onboarding details', parsed.error.flatten());
    }

    const result = await submitPublicOnboarding(getDb(), token, parsed.data);
    return Response.json({ data: result }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
