'use client';

export type VoiceAlertMode = 'bilingual' | 'en' | 'hi' | 'chime';

export const PAYMENT_VOICE_CLIPS = {
  en: {
    src: '/audio/payment-due-en.mp3',
    lang: 'en-IN',
    text: "It's time to pay BizmaticX.",
  },
  hi: {
    src: '/audio/payment-due-hi.mp3',
    lang: 'hi-IN',
    text: 'बिज़मैटिक्स के पेमेंट का टाइम आ चुका है, कृपया पेमेंट पूरा करें।',
  },
} as const;

let sharedAudioCtx: AudioContext | null = null;
let audioUnlocked = false;
let voicePlaybackInFlight = false;
let lastVoicePlayedAtMs = 0;

const AUTO_VOICE_COOLDOWN_MS = 12_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio & preloads payment voice MP3 assets on the first user gesture
 * so live payment alerts and Service Worker push messages can speak smoothly.
 */
export function unlockNotificationAudio(): void {
  if (typeof window === 'undefined' || audioUnlocked) return;
  audioUnlocked = true;
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    if (typeof Audio !== 'undefined') {
      for (const clip of [PAYMENT_VOICE_CLIPS.en, PAYMENT_VOICE_CLIPS.hi]) {
        const audio = new Audio(clip.src);
        audio.preload = 'auto';
        audio.load();
      }
    }
  } catch {
    // Safe no-op when browser restricts media preloading
  }
}

/**
 * Plays a crisp chime using the Web Audio API (no external dependencies).
 * Safe no-op when audio playback is blocked before user gesture or unsupported.
 */
export async function playNotificationChime(kind: 'chime' | 'payment' = 'chime'): Promise<boolean> {
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    const notes = kind === 'payment' ? [587.33, 880, 1174.66] : [659.25, 880];

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);

      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.24);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.26);
    });

    return true;
  } catch {
    return false;
  }
}

async function defaultPlayAudioClip(src: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return false;
  }
  return new Promise((resolve) => {
    try {
      const audio = new Audio(src);
      audio.volume = 1.0;
      let settled = false;
      const timer = window.setTimeout(() => finish(false), 12_000);

      function finish(ok: boolean) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        audio.onended = null;
        audio.onerror = null;
        resolve(ok);
      }

      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);

      const maybePromise = audio.play();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        maybePromise.catch(() => finish(false));
      }
    } catch {
      resolve(false);
    }
  });
}

async function defaultSpeakTextClip(text: string, lang: string): Promise<boolean> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return false;
  }
  return new Promise((resolve) => {
    try {
      const synth = window.speechSynthesis;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = lang;
      utterance.rate = 0.96;

      const voices = synth.getVoices();
      const langPrefix = lang.split('-')[0].toLowerCase();
      const preferredVoice =
        voices.find((v) => v.lang.toLowerCase() === lang.toLowerCase()) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      let settled = false;
      const timer = window.setTimeout(() => finish(false), 12_000);
      function finish(ok: boolean) {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(ok);
      }

      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      synth.speak(utterance);
    } catch {
      resolve(false);
    }
  });
}

export interface PlayVoiceAlertOptions {
  mode?: VoiceAlertMode;
  bypassCooldown?: boolean;
  playChimeFirst?: boolean;
  nowMs?: number;
  deps?: {
    playAudio?: (src: string) => Promise<boolean>;
    speakText?: (text: string, lang: string) => Promise<boolean>;
    playChime?: (kind: 'chime' | 'payment') => Promise<boolean>;
    pause?: (ms: number) => Promise<void>;
  };
}

/**
 * Plays spoken BizmaticX payment reminder audio (`It's time to pay BizmaticX` + Hindi reminder),
 * preceded by a soft chime and backed by Web Speech + Web Audio fallbacks and deduplication lock.
 */
export async function playPaymentVoiceAlert(
  options: PlayVoiceAlertOptions = {},
): Promise<'voice' | 'tts' | 'chime' | 'skipped'> {
  const mode = options.mode ?? 'bilingual';
  const nowMs = options.nowMs ?? Date.now();
  const playAudio = options.deps?.playAudio ?? defaultPlayAudioClip;
  const speakText = options.deps?.speakText ?? defaultSpeakTextClip;
  const playChime = options.deps?.playChime ?? playNotificationChime;
  const pause = options.deps?.pause ?? sleep;

  if (voicePlaybackInFlight) {
    return 'skipped';
  }
  if (!options.bypassCooldown && nowMs - lastVoicePlayedAtMs < AUTO_VOICE_COOLDOWN_MS) {
    return 'skipped';
  }

  voicePlaybackInFlight = true;
  lastVoicePlayedAtMs = nowMs;

  try {
    if (mode === 'chime') {
      await playChime('payment');
      return 'chime';
    }

    if (options.playChimeFirst !== false) {
      await playChime('chime');
      await pause(280);
    }

    const clips =
      mode === 'en'
        ? [PAYMENT_VOICE_CLIPS.en]
        : mode === 'hi'
          ? [PAYMENT_VOICE_CLIPS.hi]
          : [PAYMENT_VOICE_CLIPS.en, PAYMENT_VOICE_CLIPS.hi];

    let usedVoiceAudio = false;
    let usedTts = false;

    for (let i = 0; i < clips.length; i += 1) {
      const clip = clips[i];
      if (i > 0) {
        await pause(240);
      }
      const playedAudio = await playAudio(clip.src);
      if (playedAudio) {
        usedVoiceAudio = true;
        continue;
      }
      const spoken = await speakText(clip.text, clip.lang);
      if (spoken) {
        usedTts = true;
      }
    }

    if (usedVoiceAudio) return 'voice';
    if (usedTts) return 'tts';

    await playChime('payment');
    return 'chime';
  } finally {
    voicePlaybackInFlight = false;
  }
}

export function resetVoiceAlertStateForTests(): void {
  voicePlaybackInFlight = false;
  lastVoicePlayedAtMs = 0;
  audioUnlocked = false;
}

const VALID_MODES = new Set<VoiceAlertMode>(['bilingual', 'en', 'hi', 'chime']);

export function getSavedSoundPreferences(): {
  soundEnabled: boolean;
  voiceMode: VoiceAlertMode;
} {
  if (typeof window === 'undefined') {
    return { soundEnabled: true, voiceMode: 'bilingual' };
  }
  try {
    const soundEnabled = window.localStorage.getItem('bizmaticx_sound_enabled') !== 'false';
    const rawMode = window.localStorage.getItem('bizmaticx_voice_mode') as VoiceAlertMode | null;
    const voiceMode = rawMode && VALID_MODES.has(rawMode) ? rawMode : 'bilingual';
    return { soundEnabled, voiceMode };
  } catch {
    return { soundEnabled: true, voiceMode: 'bilingual' };
  }
}

/**
 * Checks if a user landed via an OS push notification (`?voiceAlert=payment_due`),
 * cleans the URL parameter, and triggers the payment voice alert when balance is due.
 */
export async function consumePaymentVoiceAlertFromUrl(outstandingPaise: number): Promise<boolean> {
  if (typeof window === 'undefined' || outstandingPaise <= 0) return false;
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('voiceAlert') !== 'payment_due') return false;
    url.searchParams.delete('voiceAlert');
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);

    const prefs = getSavedSoundPreferences();
    if (!prefs.soundEnabled) return false;
    const result = await playPaymentVoiceAlert({
      mode: prefs.voiceMode,
      bypassCooldown: true,
    });
    return result !== 'skipped';
  } catch {
    return false;
  }
}
