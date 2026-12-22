'use client';

import Link from 'next/link';
import { Bell, BellRing, CheckCheck, ExternalLink, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type VoiceAlertMode,
  getSavedSoundPreferences,
  playNotificationChime,
  playPaymentVoiceAlert,
  unlockNotificationAudio,
} from '@/lib/sound-chime';
import type { NotificationItemView } from '@/modules/support-notifications/types';
import type { Role } from '@/modules/identity-access/types';

interface SerializedNotificationItem extends Omit<NotificationItemView, 'readAt' | 'createdAt'> {
  readAt: string | null;
  createdAt: string;
}

interface FeedResponse {
  unreadPersistedCount: number;
  liveAlertCount: number;
  totalBadgeCount: number;
  items: SerializedNotificationItem[];
}

interface PushStatusResponse {
  vapidPublicKey: string | null;
  pushConfigured: boolean;
  subscriptionCount: number;
  nativeDeviceCount?: number;
  soundEnabled: boolean;
  voiceMode: VoiceAlertMode;
}

const VOICE_MODE_OPTIONS: Array<{ value: VoiceAlertMode; label: string; title: string }> = [
  { value: 'bilingual', label: 'EN + HI Voice', title: 'Speak English then Hindi payment reminder' },
  { value: 'en', label: 'English', title: 'Speak English reminder only' },
  { value: 'hi', label: 'Hindi', title: 'Speak Hindi reminder only' },
  { value: 'chime', label: 'Chime', title: 'Play chime beep only (no voice)' },
];

interface NotificationBellProps {
  variant?: 'dark' | 'light';
  userRole?: Role;
}

function normalizeClientSafeVoiceMode(mode: VoiceAlertMode, isClient: boolean): VoiceAlertMode {
  return isClient && mode === 'chime' ? 'bilingual' : mode;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function NotificationBell({ variant = 'light', userRole }: NotificationBellProps) {
  const isClient = userRole === 'client';
  const [open, setOpen] = useState(false);
  const [feed, setFeed] = useState<FeedResponse | null>(null);
  const [pushStatus, setPushStatus] = useState<PushStatusResponse | null>(null);
  const [markingRead, setMarkingRead] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [localSoundEnabled, setLocalSoundEnabled] = useState(true);
  const [voiceMode, setVoiceMode] = useState<VoiceAlertMode>('bilingual');
  const prevUnreadIdsRef = useRef<Set<string> | null>(null);
  const soundEnabledRef = useRef(true);
  const voiceModeRef = useRef<VoiceAlertMode>('bilingual');

  useEffect(() => {
    soundEnabledRef.current = localSoundEnabled;
  }, [localSoundEnabled]);

  useEffect(() => {
    voiceModeRef.current = voiceMode;
  }, [voiceMode]);

  const loadFeed = useCallback(async (allowChime = false) => {
    try {
      const res = await fetch('/api/notifications');
      const json = await res.json();
      if (res.ok && json.data) {
        const nextFeed = json.data as FeedResponse;
        const unreadPersisted = nextFeed.items.filter(
          (i) => i.source === 'persisted' && i.readAt === null,
        );
        const nextUnreadIds = new Set(unreadPersisted.map((i) => i.id));

        if (allowChime && prevUnreadIdsRef.current && (isClient || soundEnabledRef.current)) {
          const brandNewItems = unreadPersisted.filter((i) => !prevUnreadIdsRef.current!.has(i.id));
          if (brandNewItems.length > 0) {
            const hasPaymentDue = brandNewItems.some((i) => i.type === 'payment_due');
            if (hasPaymentDue) {
              void playPaymentVoiceAlert({
                mode: normalizeClientSafeVoiceMode(voiceModeRef.current, isClient),
              });
            } else {
              void playNotificationChime('chime');
            }
          }
        }
        prevUnreadIdsRef.current = nextUnreadIds;
        setFeed(nextFeed);
      }
    } catch {
      // Ignore transient network failures in header indicator
    }
  }, [isClient]);

  const loadPushStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/notifications/push');
      const json = await res.json();
      if (res.ok && json.data) {
        const status = json.data as PushStatusResponse;
        setPushStatus(status);
        if (isClient) {
          setLocalSoundEnabled(true);
        } else if (status.subscriptionCount > 0 || (status.nativeDeviceCount ?? 0) > 0) {
          setLocalSoundEnabled(status.soundEnabled);
        }
        if (status.voiceMode) {
          setVoiceMode(normalizeClientSafeVoiceMode(status.voiceMode, isClient));
        }
      }
    } catch {
      // Ignore transient errors
    }
  }, [isClient]);

  useEffect(() => {
    let active = true;

    fetch('/api/notifications')
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (active && ok && json.data) {
          const initialFeed = json.data as FeedResponse;
          prevUnreadIdsRef.current = new Set(
            initialFeed.items
              .filter((i) => i.source === 'persisted' && i.readAt === null)
              .map((i) => i.id),
          );
          setFeed(initialFeed);
        }
      })
      .catch(() => {});

    fetch('/api/notifications/push')
      .then((res) => res.json().then((json) => ({ ok: res.ok, json })))
      .then(({ ok, json }) => {
        if (!active) return;
        const saved = getSavedSoundPreferences();
        if (ok && json.data) {
          const status = json.data as PushStatusResponse;
          setPushStatus(status);
          const hasRegisteredDevice =
            status.subscriptionCount > 0 || (status.nativeDeviceCount ?? 0) > 0;
          setLocalSoundEnabled(
            isClient ? true : hasRegisteredDevice ? status.soundEnabled : saved.soundEnabled,
          );
          setVoiceMode(normalizeClientSafeVoiceMode(status.voiceMode ?? saved.voiceMode, isClient));
        } else {
          setLocalSoundEnabled(isClient ? true : saved.soundEnabled);
          setVoiceMode(normalizeClientSafeVoiceMode(saved.voiceMode, isClient));
        }
      })
      .catch(() => {});

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadFeed(true);
      }
    }, 30_000);

    function handleSwMessage(event: MessageEvent) {
      if (event.data?.type === 'BIZMATICX_PUSH_RECEIVED') {
        if (isClient || soundEnabledRef.current) {
          if (event.data.payload?.voiceCue === 'payment_due') {
            void playPaymentVoiceAlert({
              mode: normalizeClientSafeVoiceMode(voiceModeRef.current, isClient),
            });
          } else {
            const cue = event.data.payload?.soundCue === 'payment' ? 'payment' : 'chime';
            void playNotificationChime(cue);
          }
        }
        void loadFeed(false);
      }
    }

    function handleRefreshEvent() {
      void loadFeed(false);
      void loadPushStatus();
    }

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
    }
    window.addEventListener('bizmaticx:refresh-notifications', handleRefreshEvent);

    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('bizmaticx:refresh-notifications', handleRefreshEvent);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      }
    };
  }, [isClient, loadFeed, loadPushStatus]);

  async function handleToggle() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      await Promise.all([loadFeed(false), loadPushStatus()]);
    }
  }

  async function handleMarkAllRead() {
    setMarkingRead(true);
    try {
      const res = await fetch('/api/notifications/read', { method: 'POST' });
      if (res.ok) {
        await loadFeed(false);
      }
    } finally {
      setMarkingRead(false);
    }
  }

  async function handleEnableDevicePush() {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      unlockNotificationAudio();
      await playNotificationChime('chime');

      if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
        setPushFeedback('In-app sound enabled! Browser background push is unsupported on this device.');
        return;
      }

      if (!pushStatus?.pushConfigured || !pushStatus.vapidPublicKey) {
        setPushFeedback('In-app sound is enabled. VAPID keys are required for background push.');
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushFeedback('Permission blocked in browser settings — allow Notifications for sound alerts.');
        return;
      }

      const reg = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const existingSub = await reg.pushManager.getSubscription();
      const sub =
        existingSub ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(pushStatus.vapidPublicKey) as BufferSource,
        }));

      const jsonSub = sub.toJSON();
      if (!jsonSub.endpoint || !jsonSub.keys?.p256dh || !jsonSub.keys?.auth) {
        setPushFeedback('Unable to read device push keys from browser.');
        return;
      }

      const saveRes = await fetch('/api/notifications/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endpoint: jsonSub.endpoint,
          keys: {
            p256dh: jsonSub.keys.p256dh,
            auth: jsonSub.keys.auth,
          },
          soundEnabled: true,
        }),
      });
      if (!saveRes.ok) {
        setPushFeedback('Failed to register device push subscription.');
        return;
      }

      setLocalSoundEnabled(true);
      try {
        window.localStorage.setItem('bizmaticx_sound_enabled', 'true');
      } catch {
        // Ignore storage error
      }
      await loadPushStatus();
      setPushFeedback('Device Push + Sound Alerts active!');
    } finally {
      setPushBusy(false);
    }
  }

  async function handleToggleSound() {
    const next = !localSoundEnabled;
    setLocalSoundEnabled(next);
    try {
      window.localStorage.setItem('bizmaticx_sound_enabled', String(next));
    } catch {
      // Ignore storage error
    }
    if (next) {
      void playNotificationChime('chime');
    }
    if ((pushStatus?.subscriptionCount ?? 0) > 0 || (pushStatus?.nativeDeviceCount ?? 0) > 0) {
      await fetch('/api/notifications/push', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ soundEnabled: next }),
      }).catch(() => {});
      await loadPushStatus();
    }
  }

  async function handleChangeVoiceMode(nextMode: VoiceAlertMode) {
    const safeMode = normalizeClientSafeVoiceMode(nextMode, isClient);
    setVoiceMode(safeMode);
    setPushFeedback(null);
    unlockNotificationAudio();
    try {
      window.localStorage.setItem('bizmaticx_voice_mode', safeMode);
    } catch {
      // Ignore storage error
    }
    if (!isClient && localSoundEnabled) {
      void playPaymentVoiceAlert({ mode: safeMode, bypassCooldown: true });
    }
    await fetch('/api/notifications/push', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voiceMode: safeMode }),
    }).catch(() => {});
  }

  async function handleSendTestPush() {
    setPushBusy(true);
    setPushFeedback(null);
    try {
      unlockNotificationAudio();
      if (localSoundEnabled) {
        await playPaymentVoiceAlert({ mode: voiceModeRef.current, bypassCooldown: true });
      }
      const res = await fetch('/api/notifications/push/test', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setPushFeedback(json.error?.message || 'Test alert failed');
        return;
      }
      if (json.data.sent > 0) {
        setPushFeedback('Voice alert & device push dispatched!');
      } else {
        setPushFeedback('Voice reminder preview played. Enable Device Push for OS banner alerts.');
      }
    } finally {
      setPushBusy(false);
    }
  }

  const badgeCount = feed?.totalBadgeCount ?? 0;
  const hasPushSubscribed =
    (pushStatus?.subscriptionCount ?? 0) > 0 || (pushStatus?.nativeDeviceCount ?? 0) > 0;
  const visibleVoiceOptions = isClient
    ? VOICE_MODE_OPTIONS.filter((opt) => opt.value !== 'chime')
    : VOICE_MODE_OPTIONS;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Open notifications"
        className={`relative inline-flex items-center justify-center rounded-xl p-2 transition ${
          variant === 'dark'
            ? 'text-slate-200 hover:bg-slate-800'
            : 'bmx-neu-pill text-[var(--bmx-ink)] hover:opacity-90'
        }`}
      >
        <Bell className="h-4 w-4" />
        {badgeCount > 0 && (
          <span
            data-testid="notification-badge"
            className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white"
          >
            {badgeCount > 99 ? '99+' : badgeCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40 bg-[var(--bmx-scrim)]"
            onClick={() => setOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label="Notifications drawer"
            style={{
              backgroundColor: 'var(--bmx-surface)',
              borderColor: 'var(--bmx-border-light)',
              color: 'var(--bmx-ink)',
            }}
            className="fixed inset-x-2.5 top-[calc(4.1rem+env(safe-area-inset-top))] z-50 flex max-h-[calc(100dvh-5.5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex-col overflow-hidden rounded-2xl border shadow-2xl sm:inset-x-auto sm:right-6 sm:top-16 sm:max-h-[calc(100dvh-5.5rem)] sm:w-96"
          >
            <div className="flex items-center justify-between border-b border-[var(--bmx-border-subtle)] bg-[var(--bmx-surface)] px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-[var(--bmx-ink)]">Notifications &amp; Alerts</h2>
                <p className="text-[11px] text-[var(--bmx-ink-muted)]">
                  {feed ? `${feed.unreadPersistedCount} unread • ${feed.liveAlertCount} live alerts` : 'Loading...'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {feed && feed.unreadPersistedCount > 0 && (
                  <button
                    type="button"
                    disabled={markingRead}
                    onClick={handleMarkAllRead}
                    className="bmx-neu-pill inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-[var(--bmx-ink)] hover:opacity-90 disabled:opacity-50"
                  >
                    <CheckCheck className="h-3 w-3" />
                    Mark read
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close notifications"
                  className="rounded-md p-1 text-[var(--bmx-ink-muted)] hover:bg-[var(--bmx-accent-soft)] hover:text-[var(--bmx-ink)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="border-b border-[var(--bmx-border-subtle)] bg-[var(--bmx-surface-alt)] px-4 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={pushBusy}
                  onClick={() => void handleEnableDevicePush()}
                  style={
                    hasPushSubscribed
                      ? {
                          backgroundColor: 'var(--bmx-success-bg)',
                          color: 'var(--bmx-success-ink)',
                        }
                      : {
                          background:
                            'linear-gradient(90deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                          color: 'var(--bmx-on-accent)',
                        }
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold shadow-xs transition hover:opacity-95 disabled:opacity-60"
                >
                  <BellRing className="h-3 w-3" />
                  {hasPushSubscribed
                    ? isClient
                      ? 'Voice & Push Active'
                      : 'Device Push Active'
                    : isClient
                      ? 'Enable Device Voice Alerts'
                      : 'Enable Device Push + Sound'}
                </button>

                {!isClient && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleToggleSound()}
                      className="bmx-neu-pill inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--bmx-ink)] transition hover:opacity-90"
                      title="Toggle notification sound"
                    >
                      {localSoundEnabled ? (
                        <>
                          <Volume2 className="h-3 w-3 text-[var(--bmx-accent-ink)]" /> Sound On
                        </>
                      ) : (
                        <>
                          <VolumeX className="h-3 w-3 text-[var(--bmx-ink-muted)]" /> Muted
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={pushBusy}
                      onClick={() => void handleSendTestPush()}
                      className="bmx-neu-pill rounded-lg px-2 py-1 text-[11px] font-medium text-[var(--bmx-ink)] transition hover:opacity-90"
                    >
                      Test Voice
                    </button>
                  </div>
                )}
              </div>
              <div className="bmx-tabs-strip mt-2" role="group" aria-label="Payment voice alert language">
                <span className="mr-1 shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--bmx-ink-muted)]">
                  Voice:
                </span>
                {visibleVoiceOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    title={opt.title}
                    onClick={() => void handleChangeVoiceMode(opt.value)}
                    style={
                      voiceMode === opt.value
                        ? {
                            background:
                              'linear-gradient(90deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                            color: 'var(--bmx-on-accent)',
                          }
                        : undefined
                    }
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[10px] font-semibold transition ${
                      voiceMode === opt.value
                        ? 'shadow-xs'
                        : 'bmx-neu-pill text-[var(--bmx-ink-muted)] hover:text-[var(--bmx-ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {pushFeedback && (
                <p className="mt-1.5 text-[11px] font-medium text-[var(--bmx-accent-ink)]">
                  {pushFeedback}
                </p>
              )}
            </div>

            <div className="bmx-thin-scroll flex-1 divide-y divide-[var(--bmx-border-subtle)] overflow-y-auto bg-[var(--bmx-surface)]">
              {!feed || feed.items.length === 0 ? (
                <p className="p-6 text-center text-xs text-[var(--bmx-ink-muted)]">
                  You are all caught up. No pending alerts or unread updates.
                </p>
              ) : (
                feed.items.map((item) => {
                  const isUnread = item.source === 'persisted' && item.readAt === null;
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className={`block px-4 py-3 transition hover:bg-[var(--bmx-surface-alt)] ${
                        isUnread ? 'bg-[var(--bmx-accent-soft)]' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span
                          style={
                            item.source === 'live_alert'
                              ? {
                                  backgroundColor: 'var(--bmx-warn-bg)',
                                  color: 'var(--bmx-warn-ink)',
                                }
                              : isUnread
                                ? {
                                    backgroundColor: 'var(--bmx-accent-soft)',
                                    color: 'var(--bmx-accent-ink)',
                                  }
                                : {
                                    backgroundColor: 'var(--bmx-surface-inset)',
                                    color: 'var(--bmx-ink-muted)',
                                  }
                          }
                          className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                        >
                          {item.source === 'live_alert'
                            ? 'Action Needed'
                            : isUnread
                              ? 'New Update'
                              : 'Read'}
                        </span>
                        <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[var(--bmx-ink-muted)]" />
                      </div>
                      <p className="mt-1 text-xs font-semibold text-[var(--bmx-ink)]">{item.title}</p>
                      <p className="mt-0.5 text-xs text-[var(--bmx-ink-muted)]">{item.body}</p>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
