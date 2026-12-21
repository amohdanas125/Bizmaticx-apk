'use client';

import { ArrowRight, Check, Palette } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { THEME_PRESETS, type ThemePresetDefinition } from '@/lib/theme/color-engine';
import { usePortalTheme } from '@/components/theme/ThemeProvider';
import type { PortalThemeRecord } from '@/modules/theme-settings/types';

export function QuickThemePopover() {
  const router = useRouter();
  const { savedTheme, commitSavedTheme } = usePortalTheme();
  const [open, setOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

  async function applyPreset(preset: ThemePresetDefinition) {
    setBusyKey(preset.presetKey);
    try {
      const res = await fetch('/api/admin/theme', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          presetKey: preset.presetKey,
          canvasHex: preset.canvasHex,
          accentHex: preset.accentHex,
          accentSecondaryHex: preset.accentSecondaryHex,
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: PortalThemeRecord };
        if (json.data) {
          commitSavedTheme(json.data);
          router.refresh();
          setOpen(false);
        }
      }
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Quick theme switcher"
        aria-expanded={open}
        title="Switch Neumorphism Theme"
        className="bmx-neu-pill inline-flex h-9 w-9 items-center justify-center rounded-xl transition hover:opacity-90"
      >
        <Palette className="h-4 w-4 text-[var(--bmx-accent-ink)]" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Quick theme picker"
          className="bmx-card bmx-animate-in fixed inset-x-2.5 top-[calc(4.1rem+env(safe-area-inset-top))] z-50 p-3 sm:inset-x-auto sm:absolute sm:right-0 sm:top-11 sm:w-[304px]"
        >
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-xs font-extrabold text-[var(--bmx-ink)]">
              Instant Theme Swap
            </span>
            <span className="text-[10px] font-semibold text-[var(--bmx-ink-muted)]">
              Auto WCAG Ink
            </span>
          </div>

          <div className="bmx-thin-scroll max-h-[min(58dvh,320px)] space-y-1.5 overflow-y-auto pr-0.5">
            {THEME_PRESETS.map((preset) => {
              const active =
                savedTheme.canvasHex.toUpperCase() === preset.canvasHex.toUpperCase() &&
                savedTheme.accentHex.toUpperCase() === preset.accentHex.toUpperCase();
              const isBusy = busyKey === preset.presetKey;
              return (
                <button
                  key={preset.presetKey}
                  type="button"
                  disabled={busyKey !== null}
                  onClick={() => void applyPreset(preset)}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                    active
                      ? 'bg-[var(--bmx-accent-soft)] font-bold text-[var(--bmx-ink)]'
                      : 'hover:bg-[var(--bmx-accent-soft)] text-[var(--bmx-ink)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <span
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-lg border border-black/15 shadow-xs"
                      style={{
                        background: `linear-gradient(135deg, ${preset.canvasHex} 48%, ${preset.accentHex} 52%)`,
                      }}
                    />
                    <span className="truncate">{isBusy ? 'Applying...' : preset.label}</span>
                  </span>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--bmx-accent-ink)]" />}
                </button>
              );
            })}
          </div>

          <Link
            href="/admin/theme"
            onClick={() => setOpen(false)}
            className="mt-2.5 flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-[var(--bmx-accent-ink)] transition hover:bg-[var(--bmx-accent-soft)]"
          >
            <span>Open Custom Color Studio</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      )}
    </div>
  );
}
