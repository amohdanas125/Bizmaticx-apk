import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { getPublicInvoicePreviewByToken } from '@/modules/billing-payments/pay-links';

export const runtime = 'nodejs';

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const preview = await getPublicInvoicePreviewByToken(getDb(), token);
    return Response.json({ data: preview });
  } catch (error) {
    return handleRouteError(error);
  }
}
