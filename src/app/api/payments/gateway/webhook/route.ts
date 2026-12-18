import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { processGatewayWebhook } from '@/modules/payment-gateway/service';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signatureHeader = request.headers.get('x-razorpay-signature');
    const eventIdHeader = request.headers.get('x-razorpay-event-id');

    const result = await processGatewayWebhook(getDb(), {
      rawBody,
      signatureHeader,
      eventIdHeader,
    });

    return Response.json({ data: result });
  } catch (error) {
    return handleRouteError(error);
  }
}
