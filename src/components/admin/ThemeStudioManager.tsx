'use client';

import { Check, Eye, Palette, RotateCcw, Save, ShieldCheck, Sparkles, Sun, Moon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  DEFAULT_THEME_CONFIG,
  THEME_PRESETS,
  computeNeumorphicTheme,
  type ThemeColorInput,
} from '@/lib/theme/color-engine';
import { usePortalTheme } from '@/components/theme/ThemeProvider';
import type { PortalThemeRecord } from '@/modules/theme-settings/types';

function ContrastPill({
  label,
  ratio,
  target,
}: {
  label: string;
  ratio: number;
  target: number;
}) {
  const pass = ratio >= target;
  return (
    <div className="bmx-neu-inset flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--bmx-ink-muted)]">
          {label}
        </p>
        <p className="tabular-nums text-sm font-extrabold text-[var(--bmx-ink)]">
          {ratio.toFixed(1)}:1{' '}
          <span className="text-[11px] font-semibold text-[var(--bmx-ink-muted)]">
            {ratio >= 7.0 ? '(WCAG AAA)' : ratio >= 4.5 ? '(WCAG AA)' : '(Boosted)'}
          </span>
        </p>
      </div>
      <span
        style={{
          backgroundColor: pass ? 'var(--bmx-success-bg)' : 'var(--bmx-warn-bg)',
          color: pass ? 'var(--bmx-success-ink)' : 'var(--bmx-warn-ink)',
        }}
        className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
      >
        {pass ? 'Optimal' : 'Min Safe'}
      </span>
    </div>
  );
}

export function ThemeStudioManager() {
  const router = useRouter();
  const { savedTheme, activeComputed, isPreviewing, setPreviewTheme, commitSavedTheme } =
    usePortalTheme();

  const [draft, setDraft] = useState<ThemeColorInput>(() => savedTheme);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Clear temporary unsaved preview if Super Admin leaves the studio without saving
  useEffect(() => {
    return () => {
      setPreviewTheme(null);
    };
  }, [setPreviewTheme]);

  function applyDraft(next: ThemeColorInput) {
    setDraft(next);
    setFeedback(null);
    setErrorMsg(null);
    setPreviewTheme(next);
  }

  async function persistTheme(inputToSave: ThemeColorInput) {
    setSaving(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/admin/theme', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(inputToSave),
      });
      const json = (await res.json()) as {
        data?: PortalThemeRecord;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setErrorMsg(json.error?.message || 'Failed to update theme.');
        return;
      }
      commitSavedTheme(json.data);
      setDraft({
        presetKey: json.data.presetKey,
        canvasHex: json.data.canvasHex,
        accentHex: json.data.accentHex,
        accentSecondaryHex: json.data.accentSecondaryHex,
      });
      setFeedback('Theme saved globally for all team members, clients, and login screens.');
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  function handleDiscardPreview() {
    setDraft(savedTheme);
    setPreviewTheme(null);
    setFeedback('Reverted unsaved preview to active saved theme.');
    setErrorMsg(null);
  }

  const diag = activeComputed.diagnostics;
  const vars = activeComputed.cssVars;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Accent Studio Header */}
      <div
        data-bmx-accent-surface="true"
        className="bmx-hero-indigo flex flex-col justify-between gap-4 rounded-3xl p-5 sm:flex-row sm:items-center sm:p-7"
      >
        <div className="space-y-2">
          <span className="bmx-on-accent-text inline-flex items-center gap-1.5 rounded-full border border-current/25 bg-black/15 px-3 py-1 text-[11px] font-semibold">
            <ShieldCheck className="h-3.5 w-3.5" />
            Owner / Super Admin Control
          </span>
          <h1 className="bmx-on-accent-text text-xl font-extrabold tracking-tight sm:text-3xl">
            Neumorphism Theme Studio
          </h1>
          <p className="bmx-on-accent-muted max-w-2xl text-xs sm:text-sm">
            Pick any light or dark canvas &amp; brand accent color. Typography, shadows, and button
            contrast automatically recalibrate via WCAG 2.1 luminance ratios so everything stays
            effortlessly readable.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isPreviewing && (
            <button
              type="button"
              disabled={saving}
              onClick={handleDiscardPreview}
              className="bmx-on-accent-text inline-flex items-center gap-1.5 rounded-xl border border-current/25 bg-black/20 px-3.5 py-2 text-xs font-semibold transition hover:bg-black/30"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Discard Preview
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={() => void persistTheme(draft)}
            data-bmx-solid="true"
            data-bmx-keep="true"
            className="inline-flex items-center gap-1.5 rounded-xl bg-white px-4 py-2 text-xs font-extrabold text-slate-900 shadow-sm transition hover:opacity-95 disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving Globally...' : 'Save Theme Globally'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          style={{
            backgroundColor: 'var(--bmx-success-bg)',
            color: 'var(--bmx-success-ink)',
            borderColor: 'var(--bmx-border-subtle)',
          }}
          className="bmx-card flex items-center gap-2 border px-4 py-3 text-xs font-bold sm:text-sm"
        >
          <Check className="h-4 w-4 shrink-0" />
          {feedback}
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            backgroundColor: 'var(--bmx-danger-bg)',
            color: 'var(--bmx-danger-ink)',
            borderColor: 'var(--bmx-border-subtle)',
          }}
          className="bmx-card border px-4 py-3 text-xs font-bold sm:text-sm"
        >
          {errorMsg}
        </div>
      )}

      {/* Curated Tactile Presets */}
      <section className="bmx-card p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold text-[var(--bmx-ink)]">
              Curated Neumorphism Presets
            </h2>
            <p className="text-xs text-[var(--bmx-ink-muted)]">
              Click any preset to live-preview across the whole app immediately
            </p>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() => applyDraft(DEFAULT_THEME_CONFIG)}
            className="bmx-neu-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset to Default
          </button>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
          {THEME_PRESETS.map((preset) => {
            const previewComputed = computeNeumorphicTheme(preset);
            const active =
              draft.canvasHex.toUpperCase() === preset.canvasHex.toUpperCase() &&
              draft.accentHex.toUpperCase() === preset.accentHex.toUpperCase();

            return (
              <button
                key={preset.presetKey}
                type="button"
                onClick={() =>
                  applyDraft({
                    presetKey: preset.presetKey,
                    canvasHex: preset.canvasHex,
                    accentHex: preset.accentHex,
                    accentSecondaryHex: preset.accentSecondaryHex,
                  })
                }
                style={{
                  backgroundColor: previewComputed.cssVars['--bmx-surface'],
                  color: previewComputed.cssVars['--bmx-ink'],
                  boxShadow: previewComputed.cssVars['--bmx-neu-sm'],
                  borderColor: active
                    ? previewComputed.cssVars['--bmx-accent']
                    : previewComputed.cssVars['--bmx-border-light'],
                }}
                className={`group flex flex-col justify-between rounded-2xl border-2 p-4 text-left transition hover:-translate-y-0.5 ${
                  active ? 'ring-2 ring-[var(--bmx-accent-ring)]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-flex h-7 w-7 items-center justify-center rounded-xl shadow-xs"
                      style={{
                        background: `linear-gradient(135deg, ${previewComputed.cssVars['--bmx-accent']}, ${previewComputed.cssVars['--bmx-accent-secondary']})`,
                        color: previewComputed.cssVars['--bmx-on-accent'],
                      }}
                    >
                      {preset.mode === 'dark' ? (
                        <Moon className="h-3.5 w-3.5" />
                      ) : (
                        <Sun className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div>
                      <p data-bmx-keep="true" className="text-sm font-extrabold">
                        {preset.label}
                      </p>
                      <p
                        data-bmx-keep="true"
                        style={{ color: previewComputed.cssVars['--bmx-ink-muted'] }}
                        className="font-mono text-[10px]"
                      >
                        {preset.canvasHex} • {preset.accentHex}
                      </p>
                    </div>
                  </div>
                  {active && (
                    <span
                      data-bmx-keep="true"
                      style={{
                        backgroundColor: previewComputed.cssVars['--bmx-accent'],
                        color: previewComputed.cssVars['--bmx-on-accent'],
                      }}
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    >
                      Selected
                    </span>
                  )}
                </div>

                <p
                  data-bmx-keep="true"
                  style={{ color: previewComputed.cssVars['--bmx-ink-muted'] }}
                  className="mt-3 text-xs leading-relaxed"
                >
                  {preset.description}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Custom Hex Color Mixers + Live Auto-Contrast Readout */}
      <div className="grid gap-5 lg:grid-cols-12">
        <section className="bmx-card space-y-4 p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center gap-2">
            <Palette className="h-4.5 w-4.5 text-[var(--bmx-accent-ink)]" />
            <div>
              <h2 className="text-base font-extrabold text-[var(--bmx-ink)]">
                Custom Color Builder
              </h2>
              <p className="text-xs text-[var(--bmx-ink-muted)]">
                Choose any custom canvas &amp; accent colors — font colors adapt live
              </p>
            </div>
          </div>

          <div className="space-y-3.5">
            {/* Canvas Surface Picker */}
            <div className="bmx-neu-inset flex items-center justify-between gap-3 rounded-2xl p-3.5">
              <div>
                <label
                  htmlFor="theme-canvas-hex"
                  className="block text-xs font-bold text-[var(--bmx-ink)]"
                >
                  Canvas &amp; Surface Color
                </label>
                <p className="text-[11px] text-[var(--bmx-ink-muted)]">
                  Controls page, cards, sidebar &amp; automatic light/dark ink polarity
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick canvas color"
                  value={draft.canvasHex}
                  onChange={(e) =>
                    applyDraft({
                      ...draft,
                      presetKey: 'custom',
                      canvasHex: e.target.value.toUpperCase(),
                    })
                  }
                  className="h-9 w-10 cursor-pointer rounded-xl border-0 bg-transparent p-0"
                />
                <input
                  id="theme-canvas-hex"
                  type="text"
                  value={draft.canvasHex}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft((prev) => ({ ...prev, presetKey: 'custom', canvasHex: val }));
                    if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
                      setPreviewTheme({ ...draft, presetKey: 'custom', canvasHex: val.trim() });
                    }
                  }}
                  className="w-24 rounded-xl px-2.5 py-1.5 font-mono text-xs font-bold uppercase"
                />
              </div>
            </div>

            {/* Primary Accent Picker */}
            <div className="bmx-neu-inset flex items-center justify-between gap-3 rounded-2xl p-3.5">
              <div>
                <label
                  htmlFor="theme-accent-hex"
                  className="block text-xs font-bold text-[var(--bmx-ink)]"
                >
                  Primary Brand Accent
                </label>
                <p className="text-[11px] text-[var(--bmx-ink-muted)]">
                  Active nav pills, buttons, charts &amp; hero primary stop
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick primary accent color"
                  value={draft.accentHex}
                  onChange={(e) =>
                    applyDraft({
                      ...draft,
                      presetKey: 'custom',
                      accentHex: e.target.value.toUpperCase(),
                    })
                  }
                  className="h-9 w-10 cursor-pointer rounded-xl border-0 bg-transparent p-0"
                />
                <input
                  id="theme-accent-hex"
                  type="text"
                  value={draft.accentHex}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft((prev) => ({ ...prev, presetKey: 'custom', accentHex: val }));
                    if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
                      setPreviewTheme({ ...draft, presetKey: 'custom', accentHex: val.trim() });
                    }
                  }}
                  className="w-24 rounded-xl px-2.5 py-1.5 font-mono text-xs font-bold uppercase"
                />
              </div>
            </div>

            {/* Secondary Accent Picker */}
            <div className="bmx-neu-inset flex items-center justify-between gap-3 rounded-2xl p-3.5">
              <div>
                <label
                  htmlFor="theme-secondary-hex"
                  className="block text-xs font-bold text-[var(--bmx-ink)]"
                >
                  Secondary Gradient Accent
                </label>
                <p className="text-[11px] text-[var(--bmx-ink-muted)]">
                  Gradient blend for hero banners, progress bars &amp; active highlights
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick secondary accent color"
                  value={draft.accentSecondaryHex ?? '#059669'}
                  onChange={(e) =>
                    applyDraft({
                      ...draft,
                      presetKey: 'custom',
                      accentSecondaryHex: e.target.value.toUpperCase(),
                    })
                  }
                  className="h-9 w-10 cursor-pointer rounded-xl border-0 bg-transparent p-0"
                />
                <input
                  id="theme-secondary-hex"
                  type="text"
                  value={draft.accentSecondaryHex ?? '#059669'}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDraft((prev) => ({ ...prev, presetKey: 'custom', accentSecondaryHex: val }));
                    if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
                      setPreviewTheme({
                        ...draft,
                        presetKey: 'custom',
                        accentSecondaryHex: val.trim(),
                      });
                    }
                  }}
                  className="w-24 rounded-xl px-2.5 py-1.5 font-mono text-xs font-bold uppercase"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Live WCAG Diagnostics & Component Sandbox */}
        <section className="bmx-card space-y-4 p-5 sm:p-6 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Eye className="h-4.5 w-4.5 text-[var(--bmx-accent-ink)]" />
              <div>
                <h2 className="text-base font-extrabold text-[var(--bmx-ink)]">
                  Auto-Contrast &amp; Visibility Engine
                </h2>
                <p className="text-xs text-[var(--bmx-ink-muted)]">
                  Detected mode:{' '}
                  <span className="font-bold text-[var(--bmx-ink)]">
                    {diag.isDarkCanvas ? 'Dark Neumorphism (Light Ink)' : 'Light Neumorphism (Dark Ink)'}
                  </span>
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bmx-accent-soft)] px-2.5 py-1 text-[11px] font-bold text-[var(--bmx-accent-ink)]">
              <Sparkles className="h-3 w-3" />
              {diag.wcagBodyGrade} Safe
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <ContrastPill label="Body Typography" ratio={diag.bodyContrast} target={7.0} />
            <ContrastPill label="Muted Captions" ratio={diag.mutedContrast} target={4.5} />
            <ContrastPill label="Accent Button Text" ratio={diag.accentContrast} target={4.5} />
            <ContrastPill label="Accent Links" ratio={diag.accentLinkContrast} target={4.5} />
          </div>

          {/* Derived Token Swatches */}
          <div className="bmx-neu-inset rounded-2xl p-4">
            <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-[var(--bmx-ink-muted)]">
              Auto-Derived Accessible Tokens
            </p>
            <div className="grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-4">
              {[
                { name: 'Surface', val: vars['--bmx-surface'] },
                { name: 'Body Ink', val: vars['--bmx-ink'] },
                { name: 'Muted Ink', val: vars['--bmx-ink-muted'] },
                { name: 'Button Ink', val: vars['--bmx-on-accent'] },
              ].map((sw) => (
                <div key={sw.name} className="flex items-center gap-2">
                  <span
                    className="h-6 w-6 shrink-0 rounded-lg border border-black/10 shadow-xs"
                    style={{ backgroundColor: sw.val }}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-bold text-[var(--bmx-ink)]">{sw.name}</p>
                    <p className="truncate font-mono text-[10px] text-[var(--bmx-ink-muted)]">
                      {sw.val}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
