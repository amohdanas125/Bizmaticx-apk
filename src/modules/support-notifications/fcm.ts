import crypto from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import { fcmDeviceTokens, users } from '@/db/schema';
import { type FirebaseMessagingEnv, getFirebaseMessagingEnv } from '@/lib/env';
import type { AuthContext } from '@/modules/identity-access/types';
import { type VoiceAlertMode, normalizeVoiceAlertMode } from './push';

export type FcmChannelId =
  | 'bizmaticx_payment_due_v1'
  | 'bizmaticx_payment_due_en_v1'
  | 'bizmaticx_payment_due_hi_v1'
  | 'bizmaticx_alerts_v1'
  | 'bizmaticx_silent_v1';

export interface FcmPushInput {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  soundCue?: 'chime' | 'payment';
  voiceCue?: 'payment_due' | null;
}

export interface FcmSendSummary {
  attempted: number;
  sent: number;
  removedExpired: number;
  failed: number;
  configured: boolean;
}

let cachedAccessToken: { token: string; expiresAtMs: number; clientEmail: string } | null = null;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/** Resolves the Android NotificationChannel ID + raw audio resource matching user voice & mute settings. */
export function resolveAndroidNotificationChannel(options: {
  soundEnabled: boolean;
  voiceMode: VoiceAlertMode;
  voiceCue?: 'payment_due' | null;
}): { channelId: FcmChannelId; soundName: string | null } {
  if (!options.soundEnabled) {
    return { channelId: 'bizmaticx_silent_v1', soundName: null };
  }
  if (options.voiceCue === 'payment_due') {
    if (options.voiceMode === 'en') {
      return { channelId: 'bizmaticx_payment_due_en_v1', soundName: 'payment_due_en' };
    }
    if (options.voiceMode === 'hi') {
      return { channelId: 'bizmaticx_payment_due_hi_v1', soundName: 'payment_due_hi' };
    }
    if (options.voiceMode === 'bilingual') {
      return { channelId: 'bizmaticx_payment_due_v1', soundName: 'payment_due_voice' };
    }
  }
  return { channelId: 'bizmaticx_alerts_v1', soundName: 'default' };
}

/** Builds an RS256 Google Service Account JWT and exchanges it for a short-lived FCM v1 access token. */
async function getFirebaseAccessToken(
  env: FirebaseMessagingEnv,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  if (!env.clientEmail || !env.privateKey) {
    throw new Error('Firebase messaging credentials missing');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (
    cachedAccessToken &&
    cachedAccessToken.clientEmail === env.clientEmail &&
    cachedAccessToken.expiresAtMs > Date.now() + 60_000
  ) {
    return cachedAccessToken.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: env.clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  const signature = base64UrlEncode(signer.sign(env.privateKey));
  const assertion = `${unsignedJwt}.${signature}`;

  const tokenRes = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!tokenRes.ok) {
    throw new Error(`Google OAuth token exchange failed with ${tokenRes.status}`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string; expires_in?: number };
  if (!tokenJson.access_token) {
    throw new Error('Google OAuth token response missing access_token');
  }

  const expiresInMs = Math.max(300, Number(tokenJson.expires_in ?? 3600)) * 1000;
  cachedAccessToken = {
    token: tokenJson.access_token,
    expiresAtMs: Date.now() + expiresInMs,
    clientEmail: env.clientEmail,
  };
  return tokenJson.access_token;
}

export async function getFcmStatusForUser(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<{ fcmConfigured: boolean; deviceCount: number }> {
  const env = getFirebaseMessagingEnv();
  const rows = await db
    .select({ id: fcmDeviceTokens.id })
    .from(fcmDeviceTokens)
    .where(eq(fcmDeviceTokens.userId, ctx.userId));
  return {
    fcmConfigured: env.isConfigured,
    deviceCount: rows.length,
  };
}

export async function saveFcmDeviceToken(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    token: string;
    platform?: string;
    deviceLabel?: string | null;
    soundEnabled?: boolean;
  },
): Promise<{ id: string; soundEnabled: boolean }> {
  const now = new Date();
  const cleanToken = input.token.trim();
  const effectiveSoundEnabled = ctx.role === 'client' ? true : (input.soundEnabled ?? true);
  const [row] = await db
    .insert(fcmDeviceTokens)
    .values({
      userId: ctx.userId,
      token: cleanToken,
      platform: input.platform?.trim().slice(0, 32) || 'android',
      deviceLabel: input.deviceLabel?.trim().slice(0, 200) || null,
      soundEnabled: effectiveSoundEnabled,
      failureCount: 0,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [fcmDeviceTokens.userId, fcmDeviceTokens.token],
      set: {
        platform: input.platform?.trim().slice(0, 32) || 'android',
        deviceLabel: input.deviceLabel?.trim().slice(0, 200) || null,
        soundEnabled: effectiveSoundEnabled,
        failureCount: 0,
        updatedAt: now,
      },
    })
    .returning({ id: fcmDeviceTokens.id, soundEnabled: fcmDeviceTokens.soundEnabled });

  return row;
}

export async function removeFcmDeviceToken(
  db: AppDatabase,
  ctx: AuthContext,
  token?: string | null,
): Promise<{ removedCount: number }> {
  const condition = token
    ? and(eq(fcmDeviceTokens.userId, ctx.userId), eq(fcmDeviceTokens.token, token.trim()))
    : eq(fcmDeviceTokens.userId, ctx.userId);

  const deleted = await db
    .delete(fcmDeviceTokens)
    .where(condition)
    .returning({ id: fcmDeviceTokens.id });
  return { removedCount: deleted.length };
}

/**
 * Dispatches native Android FCM HTTP v1 push notifications (targeting custom voice channels
 * when voiceCue === 'payment_due') and automatically prunes expired/unregistered tokens.
 */
export async function sendFcmPushToUsers(
  db: DbExecutor,
  userIds: readonly string[],
  payload: FcmPushInput,
  options?: {
    envOverride?: FirebaseMessagingEnv;
    accessTokenOverride?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<FcmSendSummary> {
  const env = options?.envOverride ?? getFirebaseMessagingEnv();
  if (!env.isConfigured || !env.projectId || !env.clientEmail || !env.privateKey) {
    return { attempted: 0, sent: 0, removedExpired: 0, failed: 0, configured: false };
  }

  const uniqueUserIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueUserIds.length === 0) {
    return { attempted: 0, sent: 0, removedExpired: 0, failed: 0, configured: true };
  }

  const tokenRows = await db
    .select({
      id: fcmDeviceTokens.id,
      userId: fcmDeviceTokens.userId,
      token: fcmDeviceTokens.token,
      soundEnabled: fcmDeviceTokens.soundEnabled,
      failureCount: fcmDeviceTokens.failureCount,
      voiceAlertMode: users.voiceAlertMode,
      userRole: users.role,
    })
    .from(fcmDeviceTokens)
    .innerJoin(users, eq(fcmDeviceTokens.userId, users.id))
    .where(inArray(fcmDeviceTokens.userId, uniqueUserIds));

  if (tokenRows.length === 0) {
    return { attempted: 0, sent: 0, removedExpired: 0, failed: 0, configured: true };
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  let accessToken: string;
  try {
    accessToken = options?.accessTokenOverride ?? (await getFirebaseAccessToken(env, fetchImpl));
  } catch {
    return {
      attempted: tokenRows.length,
      sent: 0,
      removedExpired: 0,
      failed: tokenRows.length,
      configured: true,
    };
  }

  let sent = 0;
  let removedExpired = 0;
  let failed = 0;
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(env.projectId)}/messages:send`;

  await Promise.all(
    tokenRows.map(async (row) => {
      const rawVoiceMode = normalizeVoiceAlertMode(row.voiceAlertMode);
      const isClientUser = row.userRole === 'client';
      const voiceMode = isClientUser && rawVoiceMode === 'chime' ? 'bilingual' : rawVoiceMode;
      const { channelId, soundName } = resolveAndroidNotificationChannel({
        soundEnabled: isClientUser ? true : row.soundEnabled,
        voiceMode,
        voiceCue: payload.voiceCue ?? null,
      });

      let targetUrl = payload.url ?? '/dashboard';
      if (payload.voiceCue === 'payment_due' && !targetUrl.includes('voiceAlert=')) {
        targetUrl = `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}voiceAlert=payment_due`;
      }

      const androidNotification: Record<string, unknown> = {
        channel_id: channelId,
        tag: payload.tag ?? 'bizmaticx-alert',
      };
      if (soundName && soundName !== 'default') {
        androidNotification.sound = soundName;
        androidNotification.default_sound = false;
      } else if (soundName === 'default') {
        androidNotification.default_sound = true;
      }

      try {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token: row.token,
              notification: {
                title: payload.title,
                body: payload.body,
              },
              data: {
                url: targetUrl,
                soundCue: payload.soundCue ?? 'chime',
                voiceCue: payload.voiceCue ?? '',
                channelId,
              },
              android: {
                priority: 'HIGH',
                notification: androidNotification,
              },
            },
          }),
        });

        if (res.ok) {
          sent += 1;
          await db
            .update(fcmDeviceTokens)
            .set({ failureCount: 0, lastSuccessAt: new Date(), updatedAt: new Date() })
            .where(eq(fcmDeviceTokens.id, row.id));
          return;
        }

        const errText = await res.text().catch(() => '');
        const isExpired =
          res.status === 404 ||
          errText.includes('UNREGISTERED') ||
          errText.includes('Requested entity was not found');
        if (isExpired) {
          removedExpired += 1;
          await db.delete(fcmDeviceTokens).where(eq(fcmDeviceTokens.id, row.id));
        } else {
          failed += 1;
          await db
            .update(fcmDeviceTokens)
            .set({ failureCount: row.failureCount + 1, updatedAt: new Date() })
            .where(eq(fcmDeviceTokens.id, row.id));
        }
      } catch {
        failed += 1;
        await db
          .update(fcmDeviceTokens)
          .set({ failureCount: row.failureCount + 1, updatedAt: new Date() })
          .where(eq(fcmDeviceTokens.id, row.id));
      }
    }),
  );

  return {
    attempted: tokenRows.length,
    sent,
    removedExpired,
    failed,
    configured: true,
  };
}

export function resetFirebaseTokenCacheForTests(): void {
  cachedAccessToken = null;
}
