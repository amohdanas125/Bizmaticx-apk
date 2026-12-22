import crypto from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetFirebaseTokenCacheForTests,
  resolveAndroidNotificationChannel,
  sendFcmPushToUsers,
} from '@/modules/support-notifications/fcm';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import { hashPassword } from '@/modules/identity-access/crypto';
import { fcmDeviceTokens, users } from '@/db/schema';
import { eq } from 'drizzle-orm';

describe('resolveAndroidNotificationChannel', () => {
  it('routes payment_due voice cues to matching EN/HI/bilingual channels', () => {
    expect(
      resolveAndroidNotificationChannel({
        soundEnabled: true,
        voiceMode: 'bilingual',
        voiceCue: 'payment_due',
      }),
    ).toEqual({ channelId: 'bizmaticx_payment_due_v1', soundName: 'payment_due_voice' });

    expect(
      resolveAndroidNotificationChannel({
        soundEnabled: true,
        voiceMode: 'en',
        voiceCue: 'payment_due',
      }),
    ).toEqual({ channelId: 'bizmaticx_payment_due_en_v1', soundName: 'payment_due_en' });

    expect(
      resolveAndroidNotificationChannel({
        soundEnabled: true,
        voiceMode: 'hi',
        voiceCue: 'payment_due',
      }),
    ).toEqual({ channelId: 'bizmaticx_payment_due_hi_v1', soundName: 'payment_due_hi' });
  });

  it('uses general chime or silent channels when muted or chime-only', () => {
    expect(
      resolveAndroidNotificationChannel({
        soundEnabled: false,
        voiceMode: 'bilingual',
        voiceCue: 'payment_due',
      }),
    ).toEqual({ channelId: 'bizmaticx_silent_v1', soundName: null });

    expect(
      resolveAndroidNotificationChannel({
        soundEnabled: true,
        voiceMode: 'chime',
        voiceCue: 'payment_due',
      }),
    ).toEqual({ channelId: 'bizmaticx_alerts_v1', soundName: 'default' });
  });
});

describe('sendFcmPushToUsers (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    resetFirebaseTokenCacheForTests();
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle?.close();
  });

  it('dispatches FCM v1 payload with custom voice channel and prunes unregistered tokens', async () => {
    const [user] = await handle.db
      .insert(users)
      .values({
        name: 'Client Voice User',
        username: 'client_fcm_voice',
        role: 'client',
        passwordHash: await hashPassword('ClientPass!2026'),
        mustChangePassword: false,
        voiceAlertMode: 'hi',
      })
      .returning({ id: users.id });

    await handle.db.insert(fcmDeviceTokens).values([
      { userId: user.id, token: 'valid-device-token-123456', platform: 'android', soundEnabled: false },
      { userId: user.id, token: 'stale-device-token-999999', platform: 'android', soundEnabled: true },
    ]);

    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('oauth2.googleapis.com')) {
        return new Response(JSON.stringify({ access_token: 'mock-oauth-token', expires_in: 3600 }), {
          status: 200,
        });
      }
      const parsedBody = JSON.parse(String(init?.body ?? '{}'));
      if (parsedBody.message?.token === 'stale-device-token-999999') {
        return new Response(JSON.stringify({ error: { status: 'NOT_FOUND', message: 'UNREGISTERED' } }), {
          status: 404,
        });
      }
      expect(parsedBody.message.android.notification.channel_id).toBe('bizmaticx_payment_due_hi_v1');
      expect(parsedBody.message.android.notification.sound).toBe('payment_due_hi');
      expect(parsedBody.message.data.url).toBe('/pay/tok123?voiceAlert=payment_due');
      return new Response(JSON.stringify({ name: 'projects/demo/messages/1' }), { status: 200 });
    }) as unknown as typeof fetch;

    const summary = await sendFcmPushToUsers(
      handle.db,
      [user.id],
      {
        title: 'Payment Overdue',
        body: "It's time to pay BizmaticX",
        url: '/pay/tok123',
        soundCue: 'payment',
        voiceCue: 'payment_due',
      },
      {
        envOverride: {
          projectId: 'bizmaticx-demo',
          clientEmail: 'fcm@bizmaticx-demo.iam.gserviceaccount.com',
          privateKey: privatePem,
          isConfigured: true,
        },
        fetchImpl: fetchMock,
      },
    );

    expect(summary).toEqual({
      attempted: 2,
      sent: 1,
      removedExpired: 1,
      failed: 0,
      configured: true,
    });

    const remaining = await handle.db
      .select({ token: fcmDeviceTokens.token })
      .from(fcmDeviceTokens)
      .where(eq(fcmDeviceTokens.userId, user.id));
    expect(remaining.map((r) => r.token)).toEqual(['valid-device-token-123456']);
  });
});
