import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { processGatewayWebhook } from '@/modules/payment-gateway/service';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signatureHeader = request.headers.get('x-webhook-signature');
    const timestampHeader = request.headers.get('x-webhook-timestamp');
    const eventIdHeader = request.headers.get('x-idempotency-key');

    const result = await processGatewayWebhook(getDb(), {
      rawBody,
      signatureHeader,
      timestampHeader,
      eventIdHeader,
    });

    return Response.json({ data: result });
  } catch (error) {
    return handleRouteError(error);
  }
}
