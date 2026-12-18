import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import {
  VOICE_ALERT_MODES,
  getPushStatusForUser,
  removePushSubscription,
  savePushSubscription,
  updatePushSoundPreference,
} from '@/modules/support-notifications/push';

export const runtime = 'nodejs';

const SubscribeSchema = z.object({
  endpoint: z
    .string()
    .trim()
    .url('Valid push endpoint URL is required')
    .max(2048)
    .refine((u) => u.startsWith('https://'), 'Push endpoint must use HTTPS'),
  keys: z.object({
    p256dh: z.string().trim().min(10).max(512),
    auth: z.string().trim().min(6).max(256),
  }),
  soundEnabled: z.boolean().optional().default(true),
});

const SoundPreferenceSchema = z
  .object({
    soundEnabled: z.boolean().optional(),
    voiceMode: z.enum(VOICE_ALERT_MODES).optional(),
  })
  .refine(
    (v) => typeof v.soundEnabled === 'boolean' || typeof v.voiceMode === 'string',
    'At least soundEnabled or voiceMode must be provided',
  );

const UnsubscribeSchema = z.object({
  endpoint: z.string().trim().url().max(2048).optional().nullable(),
});

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const status = await getPushStatusForUser(getDb(), ctx);
    return Response.json({ data: status });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const body = await request.json().catch(() => null);
    const parsed = SubscribeSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid push subscription', parsed.error.flatten());
    }

    const userAgent = request.headers.get('user-agent');
    const saved = await savePushSubscription(getDb(), ctx, {
      ...parsed.data,
      userAgent,
    });
    return Response.json({ data: saved }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const body = await request.json().catch(() => null);
    const parsed = SoundPreferenceSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid sound preference', parsed.error.flatten());
    }

    const updated = await updatePushSoundPreference(getDb(), ctx, parsed.data);
    return Response.json({ data: updated });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const body = await request.json().catch(() => ({}));
    const parsed = UnsubscribeSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid unsubscribe payload');
    }

    const res = await removePushSubscription(getDb(), ctx, parsed.data.endpoint ?? null);
    return Response.json({ data: res });
  } catch (error) {
    return handleRouteError(error);
  }
}
