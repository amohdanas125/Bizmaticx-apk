import { getDb } from '@/db';
import { handleRouteError } from '@/lib/api-error';
import { generatePublicInvoicePdfByToken } from '@/modules/billing-payments/pay-links';

export const runtime = 'nodejs';

export async function GET(
  request: Request,
  context: { params: Promise<{ token: string }> },
) {
  try {
    const { token } = await context.params;
    const isPreview = new URL(request.url).searchParams.get('preview') === '1';
    const pdf = await generatePublicInvoicePdfByToken(getDb(), token);
    const disposition = isPreview ? 'inline' : 'attachment';
    return new Response(Buffer.from(pdf.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${disposition}; filename="${pdf.filename}"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
