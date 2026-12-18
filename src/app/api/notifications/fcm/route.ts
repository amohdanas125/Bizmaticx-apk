import { z } from 'zod';
import { getDb } from '@/db';
import { apiError, handleRouteError } from '@/lib/api-error';
import { requireRole } from '@/modules/identity-access/auth-server';
import {
  getFcmStatusForUser,
  removeFcmDeviceToken,
  saveFcmDeviceToken,
} from '@/modules/support-notifications/fcm';

export const runtime = 'nodejs';

const RegisterFcmSchema = z.object({
  token: z.string().trim().min(16).max(4096),
  platform: z.enum(['android', 'ios', 'web']).optional().default('android'),
  deviceLabel: z.string().trim().max(200).optional().nullable(),
  soundEnabled: z.boolean().optional().default(true),
});

const DeleteFcmSchema = z.object({
  token: z.string().trim().min(1).max(4096).optional().nullable(),
});

export async function GET() {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const status = await getFcmStatusForUser(getDb(), ctx);
    return Response.json({ data: status });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const body = await request.json().catch(() => null);
    const parsed = RegisterFcmSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid FCM device token', parsed.error.flatten());
    }

    const deviceLabel =
      parsed.data.deviceLabel || request.headers.get('user-agent') || 'BizmaticX Android';
    const saved = await saveFcmDeviceToken(getDb(), ctx, {
      ...parsed.data,
      deviceLabel,
    });
    return Response.json({ data: saved }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const ctx = await requireRole(['super_admin', 'admin_manager', 'employee', 'client']);
    const body = await request.json().catch(() => ({}));
    const parsed = DeleteFcmSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(422, 'VALIDATION_ERROR', 'Invalid FCM delete request', parsed.error.flatten());
    }

    const removed = await removeFcmDeviceToken(getDb(), ctx, parsed.data.token);
    return Response.json({ data: removed });
  } catch (error) {
    return handleRouteError(error);
  }
}
