import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { resolveRequestBaseUrl } from '@/lib/env';
import { requireRole } from '@/modules/identity-access/auth-server';
import { createGatewayOrder, listGatewayOrders } from '@/modules/payment-gateway/service';
import { CreateGatewayOrderSchema } from '@/modules/payment-gateway/validators';

export const runtime = 'nodejs';

const QuerySchema = z.object({
  clientId: z.string().uuid().optional(),
  invoiceId: z.string().uuid().optional(),
});

export async function GET(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const url = new URL(request.url);
    const parsed = QuerySchema.safeParse({
      clientId: url.searchParams.get('clientId') ?? undefined,
      invoiceId: url.searchParams.get('invoiceId') ?? undefined,
    });
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid query parameters', parsed.error.flatten());
    }

    const orders = await listGatewayOrders(getDb(), ctx, parsed.data);
    return Response.json({ data: orders });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'client']);
    const body = await request.json().catch(() => null);
    const parsed = CreateGatewayOrderSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid gateway order payload', parsed.error.flatten());
    }

    const session = await createGatewayOrder(getDb(), ctx, {
      ...parsed.data,
      appBaseUrl: resolveRequestBaseUrl(request),
    });
    return Response.json({ data: session }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}
