import crypto from 'node:crypto';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { getCronSecret } from '@/lib/env';
import { runAutomatedPaymentDunning } from '@/modules/messaging-automation/dunning';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isAuthorizedCronRequest(request: Request): boolean {
  const configuredSecret = getCronSecret();
  if (!configuredSecret) return false;

  const authHeader = request.headers.get('authorization') ?? '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const xCronSecret = request.headers.get('x-cron-secret')?.trim() || '';
  const candidate = bearerToken || xCronSecret;
  if (!candidate) return false;

  const a = Buffer.from(configuredSecret, 'utf8');
  const b = Buffer.from(candidate, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function handleCronRun(request: Request) {
  try {
    if (!getCronSecret()) {
      return apiError(503, 'INTERNAL_ERROR', 'CRON_SECRET is not configured');
    }
    if (!isAuthorizedCronRequest(request)) {
      return apiError(401, 'UNAUTHENTICATED', 'Invalid cron authorization secret');
    }

    const url = new URL(request.url);
    const forceOutsideHours = url.searchParams.get('force') === '1';
    const dryRun = url.searchParams.get('dryRun') === '1';

    const summary = await runAutomatedPaymentDunning(getDb(), {
      actorUserId: null,
      forceOutsideHours,
      dryRun,
    });
    return Response.json({ data: summary });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function GET(request: Request) {
  return handleCronRun(request);
}

export async function POST(request: Request) {
  return handleCronRun(request);
}
