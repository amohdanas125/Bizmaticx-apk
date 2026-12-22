import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { resolveRequestBaseUrl } from '@/lib/env';
import {
  completePublicSandboxPaymentByToken,
  createPublicGatewayOrderByToken,
  verifyPublicGatewayPaymentByToken,
} from '@/modules/billing-payments/pay-links';

export const runtime = 'nodejs';

const CheckoutActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_order'),
    amountPaise: z.number().int().min(1).optional(),
  }),
  z.object({
    action: z.literal('verify_payment'),
    orderId: z.string().trim().min(3).max(120),
    paymentId: z.string().trim().min(3).max(120).optional(),
    signature: z.string().trim().min(10).max(256).optional(),
  }),
  z.object({
    action: z.literal('sandbox_complete'),
    orderId: z.string().trim().min(3).max(120),
  }),
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const body = await request.json().catch(() => null);
    const parsed = CheckoutActionSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid payment action', parsed.error.flatten());
    }

    const db = getDb();
    if (parsed.data.action === 'create_order') {
      const session = await createPublicGatewayOrderByToken(
        db,
        token,
        parsed.data.amountPaise,
        resolveRequestBaseUrl(request),
      );
      return Response.json({ data: session }, { status: 201 });
    }
    if (parsed.data.action === 'sandbox_complete') {
      const result = await completePublicSandboxPaymentByToken(db, token, parsed.data.orderId);
      return Response.json({ data: result });
    }

    const result = await verifyPublicGatewayPaymentByToken(db, token, {
      orderId: parsed.data.orderId,
      paymentId: parsed.data.paymentId,
      signature: parsed.data.signature,
    });
    return Response.json({ data: result });
  } catch (error) {
    return handleRouteError(error);
  }
}
