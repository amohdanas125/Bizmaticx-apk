import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import { verifyAndCaptureGatewayPayment } from '@/modules/payment-gateway/service';
import { VerifyGatewayPaymentSchema } from '@/modules/payment-gateway/validators';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const body = await request.json().catch(() => null);
    const parsed = VerifyGatewayPaymentSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid gateway verification payload', parsed.error.flatten());
    }

    const result = await verifyAndCaptureGatewayPayment(getDb(), ctx, parsed.data);
    return Response.json({ data: result });
  } catch (error) {
    return handleRouteError(error);
  }
}
