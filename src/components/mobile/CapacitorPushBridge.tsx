'use client';

import { useEffect } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import {
  getSavedSoundPreferences,
  playNotificationChime,
  playPaymentVoiceAlert,
} from '@/lib/sound-chime';
import type { Role } from '@/modules/identity-access/types';

interface CapacitorPushBridgeProps {
  userId: string;
  userRole?: Role;
}

/**
 * Registers native Android FCM push listeners inside the Capacitor APK WebView.
 * Safe no-op on normal web browsers (`!Capacitor.isNativePlatform()`).
 */
export function CapacitorPushBridge({ userId, userRole }: CapacitorPushBridgeProps) {
  const isClient = userRole === 'client';
  useEffect(() => {
    if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) {
      return;
    }

    let cancelled = false;
    const handles: PluginListenerHandle[] = [];

    async function setupNativePush() {
      try {
        let perm = await PushNotifications.checkPermissions();
        if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
          perm = await PushNotifications.requestPermissions();
        }
        if (perm.receive !== 'granted' || cancelled) {
          return;
        }

        const regHandle = await PushNotifications.addListener('registration', (token) => {
          const prefs = getSavedSoundPreferences();
          void fetch('/api/notifications/fcm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token: token.value,
              platform: Capacitor.getPlatform(),
              soundEnabled: isClient ? true : prefs.soundEnabled,
            }),
          })
            .then(() => {
              window.dispatchEvent(new CustomEvent('bizmaticx:refresh-notifications'));
            })
            .catch(() => {});
        });
        handles.push(regHandle);

        const fgHandle = await PushNotifications.addListener(
          'pushNotificationReceived',
          (notification) => {
            const prefs = getSavedSoundPreferences();
            const data = (notification.data ?? {}) as Record<string, unknown>;
            const shouldPlay = isClient || prefs.soundEnabled;
            const voiceMode = isClient && prefs.voiceMode === 'chime' ? 'bilingual' : prefs.voiceMode;
            if (shouldPlay) {
              if (data.voiceCue === 'payment_due') {
                void playPaymentVoiceAlert({ mode: voiceMode });
              } else {
                const cue = data.soundCue === 'payment' ? 'payment' : 'chime';
                void playNotificationChime(cue);
              }
            }
            window.dispatchEvent(new CustomEvent('bizmaticx:refresh-notifications'));
          },
        );
        handles.push(fgHandle);

        const actionHandle = await PushNotifications.addListener(
          'pushNotificationActionPerformed',
          (action) => {
            const data = (action.notification.data ?? {}) as Record<string, unknown>;
            const rawUrl = typeof data.url === 'string' ? data.url : '';
            if (rawUrl.startsWith('/') && !rawUrl.startsWith('//')) {
              window.location.assign(new URL(rawUrl, window.location.origin).href);
            }
          },
        );
        handles.push(actionHandle);

        if (!cancelled) {
          await PushNotifications.register();
        }
      } catch {
        // Ignore if Google Play Services or google-services.json is unavailable
      }
    }

    void setupNativePush();

    return () => {
      cancelled = true;
      for (const h of handles) {
        void h.remove().catch(() => {});
      }
    };
  }, [userId, isClient]);

  return null;
}
