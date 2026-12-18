import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PAYMENT_VOICE_CLIPS,
  playPaymentVoiceAlert,
  resetVoiceAlertStateForTests,
} from '@/lib/sound-chime';

describe('playPaymentVoiceAlert', () => {
  beforeEach(() => {
    resetVoiceAlertStateForTests();
  });

  it('plays chime then English and Hindi voice clips sequentially in bilingual mode', async () => {
    const playedSrcs: string[] = [];
    const chimeCalls: string[] = [];
    const pauses: number[] = [];

    const outcome = await playPaymentVoiceAlert({
      mode: 'bilingual',
      nowMs: 20_000,
      deps: {
        playChime: async (kind) => {
          chimeCalls.push(kind);
          return true;
        },
        playAudio: async (src) => {
          playedSrcs.push(src);
          return true;
        },
        speakText: async () => false,
        pause: async (ms) => {
          pauses.push(ms);
        },
      },
    });

    expect(outcome).toBe('voice');
    expect(chimeCalls).toEqual(['chime']);
    expect(playedSrcs).toEqual([PAYMENT_VOICE_CLIPS.en.src, PAYMENT_VOICE_CLIPS.hi.src]);
    expect(pauses).toEqual([280, 240]);
  });

  it('respects single-language en, hi, and chime-only modes', async () => {
    const enSrcs: string[] = [];
    await playPaymentVoiceAlert({
      mode: 'en',
      bypassCooldown: true,
      deps: {
        playChime: async () => true,
        playAudio: async (src) => {
          enSrcs.push(src);
          return true;
        },
        speakText: async () => false,
        pause: async () => {},
      },
    });
    expect(enSrcs).toEqual([PAYMENT_VOICE_CLIPS.en.src]);

    const hiSrcs: string[] = [];
    await playPaymentVoiceAlert({
      mode: 'hi',
      bypassCooldown: true,
      deps: {
        playChime: async () => true,
        playAudio: async (src) => {
          hiSrcs.push(src);
          return true;
        },
        speakText: async () => false,
        pause: async () => {},
      },
    });
    expect(hiSrcs).toEqual([PAYMENT_VOICE_CLIPS.hi.src]);

    const chimeAudioSrcs: string[] = [];
    const chimeKinds: string[] = [];
    const chimeOutcome = await playPaymentVoiceAlert({
      mode: 'chime',
      bypassCooldown: true,
      deps: {
        playChime: async (kind) => {
          chimeKinds.push(kind);
          return true;
        },
        playAudio: async (src) => {
          chimeAudioSrcs.push(src);
          return true;
        },
        speakText: async () => false,
        pause: async () => {},
      },
    });
    expect(chimeOutcome).toBe('chime');
    expect(chimeKinds).toEqual(['payment']);
    expect(chimeAudioSrcs).toEqual([]);
  });

  it('falls back to Web Speech TTS then payment chime when audio playback fails', async () => {
    const spoken: Array<{ text: string; lang: string }> = [];
    const ttsOutcome = await playPaymentVoiceAlert({
      mode: 'bilingual',
      bypassCooldown: true,
      deps: {
        playChime: async () => true,
        playAudio: async () => false,
        speakText: async (text, lang) => {
          spoken.push({ text, lang });
          return true;
        },
        pause: async () => {},
      },
    });
    expect(ttsOutcome).toBe('tts');
    expect(spoken).toEqual([
      { text: PAYMENT_VOICE_CLIPS.en.text, lang: 'en-IN' },
      { text: PAYMENT_VOICE_CLIPS.hi.text, lang: 'hi-IN' },
    ]);

    const chimeKinds: string[] = [];
    const fallbackOutcome = await playPaymentVoiceAlert({
      mode: 'bilingual',
      bypassCooldown: true,
      deps: {
        playChime: async (kind) => {
          chimeKinds.push(kind);
          return true;
        },
        playAudio: async () => false,
        speakText: async () => false,
        pause: async () => {},
      },
    });
    expect(fallbackOutcome).toBe('chime');
    expect(chimeKinds).toEqual(['chime', 'payment']);
  });

  it('enforces automatic cooldown and prevents overlapping concurrent playbacks', async () => {
    const deps = {
      playChime: vi.fn(async () => true),
      playAudio: vi.fn(async () => true),
      speakText: vi.fn(async () => false),
      pause: vi.fn(async () => {}),
    };

    const first = await playPaymentVoiceAlert({ mode: 'en', nowMs: 50_000, deps });
    const tooSoon = await playPaymentVoiceAlert({ mode: 'en', nowMs: 55_000, deps });
    const forced = await playPaymentVoiceAlert({
      mode: 'en',
      nowMs: 55_000,
      bypassCooldown: true,
      deps,
    });
    expect(first).toBe('voice');
    expect(tooSoon).toBe('skipped');
    expect(forced).toBe('voice');

    // Verify in-flight concurrency guard drops overlapping simultaneous playback
    const deferred: { resolve?: () => void } = {};
    const slowDeps = {
      playChime: async () => true,
      playAudio: () =>
        new Promise<boolean>((resolve) => {
          deferred.resolve = () => resolve(true);
        }),
      speakText: async () => false,
      pause: async () => {},
    };

    const p1 = playPaymentVoiceAlert({ mode: 'en', bypassCooldown: true, deps: slowDeps });
    await Promise.resolve();
    const p2 = await playPaymentVoiceAlert({ mode: 'hi', bypassCooldown: true, deps: slowDeps });
    expect(p2).toBe('skipped');
    deferred.resolve?.();
    expect(await p1).toBe('voice');
  });
});
