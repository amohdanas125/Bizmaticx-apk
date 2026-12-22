import { and, eq, inArray, or } from 'drizzle-orm';
import { sendNotification, setVapidDetails } from 'web-push';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  fcmDeviceTokens,
  pushSubscriptions,
  userClientAssignments,
  users,
} from '@/db/schema';
import { getVapidEnv } from '@/lib/env';
import type { AuthContext } from '@/modules/identity-access/types';
import { sendFcmPushToUsers } from './fcm';

export const VOICE_ALERT_MODES = ['bilingual', 'en', 'hi', 'chime'] as const;
export type VoiceAlertMode = (typeof VOICE_ALERT_MODES)[number];

export function normalizeVoiceAlertMode(raw: string | null | undefined): VoiceAlertMode {
  return (VOICE_ALERT_MODES as readonly string[]).includes(raw ?? '')
    ? (raw as VoiceAlertMode)
    : 'bilingual';
}

export interface PushPayloadInput {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
  soundCue?: 'chime' | 'payment';
  voiceCue?: 'payment_due' | null;
}

export interface PushSendSummary {
  attempted: number;
  sent: number;
  removedExpired: number;
  failed: number;
  configured: boolean;
}

export interface PushStatusView {
  vapidPublicKey: string | null;
  pushConfigured: boolean;
  subscriptionCount: number;
  nativeDeviceCount: number;
  soundEnabled: boolean;
  voiceMode: VoiceAlertMode;
}

export async function getPushStatusForUser(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<PushStatusView> {
  const vapid = getVapidEnv();
  const [rows, fcmRows, [userRow]] = await Promise.all([
    db
      .select({
        id: pushSubscriptions.id,
        soundEnabled: pushSubscriptions.soundEnabled,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, ctx.userId)),
    db
      .select({
        id: fcmDeviceTokens.id,
        soundEnabled: fcmDeviceTokens.soundEnabled,
      })
      .from(fcmDeviceTokens)
      .where(eq(fcmDeviceTokens.userId, ctx.userId)),
    db
      .select({ voiceAlertMode: users.voiceAlertMode })
      .from(users)
      .where(eq(users.id, ctx.userId))
      .limit(1),
  ]);

  const isClient = ctx.role === 'client';
  const combinedDevices = [...rows, ...fcmRows];
  const rawVoiceMode = normalizeVoiceAlertMode(userRow?.voiceAlertMode);
  return {
    vapidPublicKey: vapid.publicKey,
    pushConfigured: vapid.isConfigured,
    subscriptionCount: rows.length,
    nativeDeviceCount: fcmRows.length,
    soundEnabled: isClient
      ? true
      : combinedDevices.length === 0
        ? true
        : combinedDevices.some((r) => r.soundEnabled),
    voiceMode: isClient && rawVoiceMode === 'chime' ? 'bilingual' : rawVoiceMode,
  };
}

export async function savePushSubscription(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    userAgent?: string | null;
    soundEnabled?: boolean;
  },
): Promise<{ id: string; soundEnabled: boolean }> {
  const now = new Date();
  const effectiveSoundEnabled = ctx.role === 'client' ? true : (input.soundEnabled ?? true);
  const [row] = await db
    .insert(pushSubscriptions)
    .values({
      userId: ctx.userId,
      endpoint: input.endpoint.trim(),
      p256dh: input.keys.p256dh.trim(),
      auth: input.keys.auth.trim(),
      userAgent: input.userAgent?.trim().slice(0, 300) || null,
      soundEnabled: effectiveSoundEnabled,
      failureCount: 0,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [pushSubscriptions.userId, pushSubscriptions.endpoint],
      set: {
        p256dh: input.keys.p256dh.trim(),
        auth: input.keys.auth.trim(),
        userAgent: input.userAgent?.trim().slice(0, 300) || null,
        soundEnabled: effectiveSoundEnabled,
        failureCount: 0,
        updatedAt: now,
      },
    })
    .returning({ id: pushSubscriptions.id, soundEnabled: pushSubscriptions.soundEnabled });

  return row;
}

export async function updatePushSoundPreference(
  db: AppDatabase,
  ctx: AuthContext,
  soundEnabledOrInput: boolean | { soundEnabled?: boolean; voiceMode?: VoiceAlertMode },
): Promise<{ updatedCount: number; soundEnabled: boolean; voiceMode: VoiceAlertMode }> {
  const rawInput =
    typeof soundEnabledOrInput === 'boolean'
      ? { soundEnabled: soundEnabledOrInput }
      : soundEnabledOrInput;
  const isClient = ctx.role === 'client';
  const input = {
    soundEnabled: isClient ? true : rawInput.soundEnabled,
    voiceMode:
      isClient && rawInput.voiceMode === 'chime' ? ('bilingual' as VoiceAlertMode) : rawInput.voiceMode,
  };

  let updatedCount = 0;
  if (typeof input.soundEnabled === 'boolean') {
    const [webRows, fcmRows] = await Promise.all([
      db
        .update(pushSubscriptions)
        .set({ soundEnabled: input.soundEnabled, updatedAt: new Date() })
        .where(eq(pushSubscriptions.userId, ctx.userId))
        .returning({ id: pushSubscriptions.id }),
      db
        .update(fcmDeviceTokens)
        .set({ soundEnabled: input.soundEnabled, updatedAt: new Date() })
        .where(eq(fcmDeviceTokens.userId, ctx.userId))
        .returning({ id: fcmDeviceTokens.id }),
    ]);
    updatedCount = webRows.length + fcmRows.length;
  }

  if (input.voiceMode) {
    await db
      .update(users)
      .set({ voiceAlertMode: input.voiceMode, updatedAt: new Date() })
      .where(eq(users.id, ctx.userId));
  }

  const latest = await getPushStatusForUser(db, ctx);
  return {
    updatedCount,
    soundEnabled: typeof input.soundEnabled === 'boolean' ? input.soundEnabled : latest.soundEnabled,
    voiceMode: latest.voiceMode,
  };
}

export async function removePushSubscription(
  db: AppDatabase,
  ctx: AuthContext,
  endpoint?: string | null,
): Promise<{ removedCount: number }> {
  const condition = endpoint
    ? and(eq(pushSubscriptions.userId, ctx.userId), eq(pushSubscriptions.endpoint, endpoint.trim()))
    : eq(pushSubscriptions.userId, ctx.userId);

  const deleted = await db
    .delete(pushSubscriptions)
    .where(condition)
    .returning({ id: pushSubscriptions.id });

  return { removedCount: deleted.length };
}

/**
 * Dispatches browser/PWA push notifications (with OS sound flag) to target users.
 * Best-effort: expired 404/410 subscriptions are cleaned up automatically without throwing.
 */
export async function sendWebPushToUsers(
  db: DbExecutor,
  userIds: readonly string[],
  payload: PushPayloadInput,
): Promise<PushSendSummary> {
  const uniqueUserIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueUserIds.length === 0) {
    return { attempted: 0, sent: 0, removedExpired: 0, failed: 0, configured: true };
  }

  const fcmPromise = sendFcmPushToUsers(db, uniqueUserIds, payload).catch(() => ({
    attempted: 0,
    sent: 0,
    removedExpired: 0,
    failed: 0,
    configured: false,
  }));

  const vapid = getVapidEnv();
  if (!vapid.isConfigured || !vapid.publicKey || !vapid.privateKey) {
    const fcmRes = await fcmPromise;
    return fcmRes;
  }

  const subs = await db
    .select({
      id: pushSubscriptions.id,
      endpoint: pushSubscriptions.endpoint,
      p256dh: pushSubscriptions.p256dh,
      auth: pushSubscriptions.auth,
      soundEnabled: pushSubscriptions.soundEnabled,
      failureCount: pushSubscriptions.failureCount,
      userRole: users.role,
    })
    .from(pushSubscriptions)
    .innerJoin(users, eq(pushSubscriptions.userId, users.id))
    .where(inArray(pushSubscriptions.userId, uniqueUserIds));

  if (subs.length === 0) {
    const fcmRes = await fcmPromise;
    return {
      attempted: fcmRes.attempted,
      sent: fcmRes.sent,
      removedExpired: fcmRes.removedExpired,
      failed: fcmRes.failed,
      configured: true,
    };
  }

  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);

  let sent = 0;
  let removedExpired = 0;
  let failed = 0;

  const [, fcmRes] = await Promise.all([
    Promise.all(
      subs.map(async (sub) => {
        const bodyJson = JSON.stringify({
          title: payload.title,
          body: payload.body,
          url: payload.url ?? '/dashboard',
          tag: payload.tag ?? 'bizmaticx-alert',
          requireInteraction: payload.requireInteraction ?? false,
          silent: sub.userRole === 'client' ? false : !sub.soundEnabled,
          soundCue: payload.soundCue ?? 'chime',
          voiceCue: payload.voiceCue ?? null,
        });

        try {
          await sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            bodyJson,
            { TTL: 86_400 },
          );
          sent += 1;
          await db
            .update(pushSubscriptions)
            .set({ failureCount: 0, lastSuccessAt: new Date(), updatedAt: new Date() })
            .where(eq(pushSubscriptions.id, sub.id));
        } catch (err) {
          const statusCode =
            err && typeof err === 'object' && 'statusCode' in err
              ? Number((err as { statusCode?: unknown }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            removedExpired += 1;
            await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
          } else {
            failed += 1;
            await db
              .update(pushSubscriptions)
              .set({ failureCount: sub.failureCount + 1, updatedAt: new Date() })
              .where(eq(pushSubscriptions.id, sub.id));
          }
        }
      }),
    ),
    fcmPromise,
  ]);

  return {
    attempted: subs.length + fcmRes.attempted,
    sent: sent + fcmRes.sent,
    removedExpired: removedExpired + fcmRes.removedExpired,
    failed: failed + fcmRes.failed,
    configured: true,
  };
}

export async function resolveClientPortalUserIds(
  db: DbExecutor,
  clientId: string,
): Promise<string[]> {
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.clientId, clientId), eq(users.role, 'client'), eq(users.status, 'active')));
  return rows.map((r) => r.id);
}

export async function resolveClientOwnerAndManagerUserIds(
  db: DbExecutor,
  clientId: string,
): Promise<string[]> {
  const [owners, assignedManagers] = await Promise.all([
    db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'super_admin'), eq(users.status, 'active'))),
    db
      .select({ userId: userClientAssignments.userId })
      .from(userClientAssignments)
      .innerJoin(users, eq(userClientAssignments.userId, users.id))
      .where(
        and(
          eq(userClientAssignments.clientId, clientId),
          or(eq(users.role, 'admin_manager'), eq(users.role, 'super_admin')),
          eq(users.status, 'active'),
        ),
      ),
  ]);

  return Array.from(new Set([...owners.map((o) => o.id), ...assignedManagers.map((m) => m.userId)]));
}
