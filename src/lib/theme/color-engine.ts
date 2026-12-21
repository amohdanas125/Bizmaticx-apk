export interface ThemeColorInput {
  presetKey: string;
  canvasHex: string;
  accentHex: string;
  accentSecondaryHex?: string | null;
}

export interface ThemePresetDefinition extends ThemeColorInput {
  label: string;
  description: string;
  mode: 'light' | 'dark';
  accentSecondaryHex: string;
}

export interface ComputedThemeDiagnostics {
  isDarkCanvas: boolean;
  bodyContrast: number;
  mutedContrast: number;
  accentContrast: number;
  accentLinkContrast: number;
  wcagBodyGrade: 'AAA' | 'AA';
}

export interface ComputedNeumorphicTheme {
  input: {
    presetKey: string;
    canvasHex: string;
    accentHex: string;
    accentSecondaryHex: string;
  };
  cssVars: Record<string, string>;
  diagnostics: ComputedThemeDiagnostics;
}

export const THEME_PRESETS: readonly ThemePresetDefinition[] = [
  {
    presetKey: 'pearl_indigo',
    label: 'Soft Pearl Indigo',
    description: 'Signature tactile light clay surface with Royal Indigo & Emerald accents',
    mode: 'light',
    canvasHex: '#E9EEF6',
    accentHex: '#4F46E5',
    accentSecondaryHex: '#059669',
  },
  {
    presetKey: 'mint_emerald',
    label: 'Mint Cloud Emerald',
    description: 'Calm botanical mint surface with crisp Emerald & Ocean depth',
    mode: 'light',
    canvasHex: '#E6F2EC',
    accentHex: '#059669',
    accentSecondaryHex: '#0284C7',
  },
  {
    presetKey: 'warm_sand',
    label: 'Warm Sand Amber',
    description: 'Editorial cream alabaster surface with Amber Gold & Teal touches',
    mode: 'light',
    canvasHex: '#F2EBE1',
    accentHex: '#D97706',
    accentSecondaryHex: '#0D9488',
  },
  {
    presetKey: 'rose_violet',
    label: 'Lavender Quartz',
    description: 'Soft studio lavender clay surface with Deep Violet & Rose accents',
    mode: 'light',
    canvasHex: '#EFEAF6',
    accentHex: '#7C3AED',
    accentSecondaryHex: '#DB2777',
  },
  {
    presetKey: 'obsidian_indigo',
    label: 'Obsidian Slate Indigo',
    description: 'Dark tactile slate Neumorphism with luminous soft light ink',
    mode: 'dark',
    canvasHex: '#1E2436',
    accentHex: '#6366F1',
    accentSecondaryHex: '#10B981',
  },
  {
    presetKey: 'forest_charcoal',
    label: 'Deep Forest Mint',
    description: 'Midnight emerald studio surface tuned for night comfort & high contrast',
    mode: 'dark',
    canvasHex: '#182220',
    accentHex: '#10B981',
    accentSecondaryHex: '#06B6D4',
  },
  {
    presetKey: 'linen_oxford',
    label: 'Warm Linen & Oxford',
    description: 'Cream linen surface (#EEE6D9) paired with Deep Oxford Navy & Steel Blue',
    mode: 'light',
    canvasHex: '#EEE6D9',
    accentHex: '#011936',
    accentSecondaryHex: '#587792',
  },
  {
    presetKey: 'ivory_cerulean',
    label: 'Ivory Cerulean Tide',
    description: 'Soft ivory cream (#FFF6E9) paired with Cerulean Blue & Teal Lagoon',
    mode: 'light',
    canvasHex: '#FFF6E9',
    accentHex: '#247BA0',
    accentSecondaryHex: '#388697',
  },
  {
    presetKey: 'parchment_terracotta',
    label: 'Parchment & Terracotta',
    description: 'Warm parchment (#EFECCA) with Terracotta Coral & Sage Olive accents',
    mode: 'light',
    canvasHex: '#EFECCA',
    accentHex: '#CD533B',
    accentSecondaryHex: '#628B48',
  },
  {
    presetKey: 'midnight_aqua',
    label: 'Midnight Cyber Aqua',
    description: 'Deep navy (#0A1128) illuminated by Cobalt Blue, Teal & Ice Aqua contrast',
    mode: 'dark',
    canvasHex: '#0A1128',
    accentHex: '#1282A2',
    accentSecondaryHex: '#034078',
  },
] as const;

export const DEFAULT_THEME_CONFIG: ThemeColorInput = {
  presetKey: THEME_PRESETS[0].presetKey,
  canvasHex: THEME_PRESETS[0].canvasHex,
  accentHex: THEME_PRESETS[0].accentHex,
  accentSecondaryHex: THEME_PRESETS[0].accentSecondaryHex,
};

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

interface HslColor {
  h: number;
  s: number;
  l: number;
}

const HEX_PATTERN = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export function normalizeHexColor(input: string): string {
  const trimmed = input.trim();
  const match = HEX_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid hex color: ${input}`);
  }
  const raw = match[1];
  const full =
    raw.length === 3
      ? `${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`
      : raw;
  return `#${full.toUpperCase()}`;
}

export function hexToRgb(hex: string): RgbColor {
  const norm = normalizeHexColor(hex).slice(1);
  return {
    r: Number.parseInt(norm.slice(0, 2), 16),
    g: Number.parseInt(norm.slice(2, 4), 16),
    b: Number.parseInt(norm.slice(4, 6), 16),
  };
}

export function rgbToHex({ r, g, b }: RgbColor): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clampByte(v).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;

  if (max === min) {
    return { h: 0, s: 0, l };
  }

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) {
    h = (gn - bn) / d + (gn < bn ? 6 : 0);
  } else if (max === gn) {
    h = (bn - rn) / d + 2;
  } else {
    h = (rn - gn) / d + 4;
  }
  h /= 6;
  return { h, s, l };
}

export function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const hue = ((h % 1) + 1) % 1;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));

  if (sat === 0) {
    const val = Math.round(lig * 255);
    return { r: val, g: val, b: val };
  }

  const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
  const p = 2 * lig - q;
  const hueToChannel = (tInput: number) => {
    let t = tInput;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  return {
    r: Math.round(hueToChannel(hue + 1 / 3) * 255),
    g: Math.round(hueToChannel(hue) * 255),
    b: Math.round(hueToChannel(hue - 1 / 3) * 255),
  };
}

export function shiftLightness(hex: string, deltaL: number): string {
  const hsl = rgbToHsl(hexToRgb(hex));
  return rgbToHex(hslToRgb({ ...hsl, l: Math.max(0, Math.min(1, hsl.l + deltaL)) }));
}

export function mixColors(hexA: string, hexB: string, weightB: number): string {
  const w = Math.max(0, Math.min(1, weightB));
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  return rgbToHex({
    r: a.r * (1 - w) + b.r * w,
    g: a.g * (1 - w) + b.g * w,
    b: a.b * (1 - w) + b.b * w,
  });
}

function toRgba(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  const a = Math.max(0, Math.min(1, Number(alpha.toFixed(3))));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** WCAG 2.1 relative luminance for #RRGGBB sRGB color. */
export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const linearize = (channel: number) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
}

/** WCAG 2.1 contrast ratio in [1, 21]. */
export function getContrastRatio(hexA: string, hexB: string): number {
  const l1 = getRelativeLuminance(hexA);
  const l2 = getRelativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return Number(((bright + 0.05) / (dark + 0.05)).toFixed(2));
}

function deriveHarmoniousSecondaryAccent(accentHex: string): string {
  const hsl = rgbToHsl(hexToRgb(accentHex));
  const shiftedHue = (hsl.h + 0.14) % 1;
  return rgbToHex(
    hslToRgb({
      h: shiftedHue,
      s: Math.max(0.45, Math.min(0.85, hsl.s)),
      l: Math.max(0.32, Math.min(0.54, hsl.l)),
    }),
  );
}

/**
 * Guarantees primary foreground ink meets target contrast (7.0 AAA preferred, or
 * highest achievable dark vs light polarity on extreme mid-tones).
 */
function pickPrimaryInk(backgroundHex: string): string {
  const darkCandidates = ['#0F172A', '#090D16', '#020617', '#000000'];
  const lightCandidates = ['#F8FAFC', '#FFFFFF'];

  const darkBest = darkCandidates[darkCandidates.length - 1];
  const lightBest = lightCandidates[lightCandidates.length - 1];
  const useDark = getContrastRatio(backgroundHex, darkBest) >= getContrastRatio(backgroundHex, lightBest);

  const pool = useDark ? darkCandidates : lightCandidates;
  for (const candidate of pool) {
    if (getContrastRatio(backgroundHex, candidate) >= 7.0) {
      return candidate;
    }
  }
  return pool[pool.length - 1];
}

/** Interpolates muted ink cleanly between canvas and primary ink until CR >= 4.6 (WCAG AA). */
function pickMutedInk(backgroundHex: string, primaryInkHex: string): string {
  for (let step = 56; step <= 100; step += 4) {
    const candidate = mixColors(backgroundHex, primaryInkHex, step / 100);
    if (getContrastRatio(backgroundHex, candidate) >= 4.6) {
      return candidate;
    }
  }
  return primaryInkHex;
}

/** Adjusts accent color lightness against surface so colored text links stay >= 4.5:1 readable. */
function pickReadableAccentLink(accentHex: string, surfaceHex: string, isDarkCanvas: boolean): string {
  if (getContrastRatio(accentHex, surfaceHex) >= 4.6) {
    return accentHex;
  }
  const hsl = rgbToHsl(hexToRgb(accentHex));
  const step = isDarkCanvas ? 0.04 : -0.04;
  let candidateL = hsl.l;
  for (let i = 0; i < 20; i++) {
    candidateL = Math.max(0.06, Math.min(0.95, candidateL + step));
    const candidate = rgbToHex(hslToRgb({ h: hsl.h, s: Math.min(0.92, hsl.s), l: candidateL }));
    if (getContrastRatio(candidate, surfaceHex) >= 4.6) {
      return candidate;
    }
  }
  return pickPrimaryInk(surfaceHex);
}

/**
 * Derives crisp accent gradient stops (--bmx-accent-fill / --bmx-accent-fill-2) and
 * chooses light (#FFFFFF) or deep (#090D16) ink so gradient buttons & hero cards ALWAYS meet CR >= 4.6.
 */
function pickAccentGradientTokens(
  accentHex: string,
  secondaryHex: string,
): { fillPrimary: string; fillSecondary: string; onAccent: string } {
  const accentLum = getRelativeLuminance(accentHex);
  const useDarkText = accentLum >= 0.42;
  const targetInk = useDarkText ? '#090D16' : '#FFFFFF';

  const ensureStopReadable = (hex: string): string => {
    if (getContrastRatio(hex, targetInk) >= 4.6) return hex;
    const hsl = rgbToHsl(hexToRgb(hex));
    const delta = useDarkText ? 0.04 : -0.04;
    let l = hsl.l;
    for (let i = 0; i < 16; i++) {
      l = Math.max(0.08, Math.min(0.92, l + delta));
      const candidate = rgbToHex(hslToRgb({ h: hsl.h, s: hsl.s, l }));
      if (getContrastRatio(candidate, targetInk) >= 4.6) {
        return candidate;
      }
    }
    return useDarkText ? '#E2E8F0' : '#1E1B4B';
  };

  return {
    fillPrimary: ensureStopReadable(accentHex),
    fillSecondary: ensureStopReadable(secondaryHex),
    onAccent: targetInk,
  };
}

export function computeNeumorphicTheme(rawInput: ThemeColorInput): ComputedNeumorphicTheme {
  const canvasHex = normalizeHexColor(rawInput.canvasHex);
  const accentHex = normalizeHexColor(rawInput.accentHex);
  const accentSecondaryHex = rawInput.accentSecondaryHex
    ? normalizeHexColor(rawInput.accentSecondaryHex)
    : deriveHarmoniousSecondaryAccent(accentHex);

  const canvasLum = getRelativeLuminance(canvasHex);
  const isDarkCanvas = canvasLum < 0.34;
  const canvasHsl = rgbToHsl(hexToRgb(canvasHex));

  // Clamp near-extreme pure white / pure black surfaces by 3% so raised Neumorphic cards remain sculpted
  const surfaceHex =
    canvasHsl.l > 0.96
      ? mixColors(canvasHex, '#CBD5E1', 0.14)
      : canvasHsl.l < 0.04
        ? shiftLightness(canvasHex, 0.04)
        : canvasHex;

  const surfaceAltHex = isDarkCanvas
    ? shiftLightness(surfaceHex, 0.03)
    : mixColors(surfaceHex, '#FFFFFF', 0.35);

  const surfaceInsetHex = isDarkCanvas
    ? shiftLightness(surfaceHex, -0.035)
    : mixColors(surfaceHex, shiftLightness(surfaceHex, -0.1), 0.45);

  const sidebarSurfaceHex = isDarkCanvas
    ? mixColors(surfaceHex, accentHex, 0.04)
    : mixColors(surfaceHex, '#FFFFFF', 0.18);

  const shadowLight = isDarkCanvas
    ? toRgba(shiftLightness(surfaceHex, 0.12), 0.55)
    : toRgba('#FFFFFF', 0.88);

  const shadowDark = isDarkCanvas
    ? toRgba('#04060B', 0.72)
    : toRgba(mixColors(shiftLightness(surfaceHex, -0.2), '#334155', 0.25), 0.46);

  const borderSoft = isDarkCanvas
    ? toRgba(shiftLightness(surfaceHex, 0.16), 0.38)
    : toRgba('#FFFFFF', 0.82);

  const borderSubtle = isDarkCanvas
    ? toRgba('#CBD5E1', 0.14)
    : toRgba(shiftLightness(surfaceHex, -0.22), 0.22);

  const inkPrimary = pickPrimaryInk(surfaceHex);
  const inkMuted = pickMutedInk(surfaceHex, inkPrimary);
  const {
    fillPrimary: accentFillPrimary,
    fillSecondary: accentFillSecondary,
    onAccent: onAccentInk,
  } = pickAccentGradientTokens(accentHex, accentSecondaryHex);
  const onAccentMuted =
    onAccentInk === '#FFFFFF' ? 'rgba(255, 255, 255, 0.86)' : 'rgba(9, 13, 22, 0.78)';
  const accentLinkInk = pickReadableAccentLink(accentHex, surfaceHex, isDarkCanvas);

  const bodyContrast = getContrastRatio(surfaceHex, inkPrimary);
  const mutedContrast = getContrastRatio(surfaceHex, inkMuted);
  const accentContrast = Math.min(
    getContrastRatio(accentFillPrimary, onAccentInk),
    getContrastRatio(accentFillSecondary, onAccentInk),
  );
  const accentLinkContrast = getContrastRatio(surfaceHex, accentLinkInk);

  const neuRaised = `8px 8px 18px ${shadowDark}, -7px -7px 16px ${shadowLight}`;
  const neuRaisedHover = `11px 11px 22px ${shadowDark}, -8px -8px 18px ${shadowLight}`;
  const neuInset = `inset 4px 4px 9px ${shadowDark}, inset -4px -4px 9px ${shadowLight}`;
  const neuSoftSm = `4px 4px 10px ${shadowDark}, -4px -4px 10px ${shadowLight}`;

  const successBg = isDarkCanvas ? toRgba('#10B981', 0.18) : toRgba('#D1FAE5', 0.85);
  const successInk = pickReadableAccentLink('#059669', surfaceHex, isDarkCanvas);
  const dangerBg = isDarkCanvas ? toRgba('#F43F5E', 0.18) : toRgba('#FFE4E6', 0.88);
  const dangerInk = pickReadableAccentLink('#E11D48', surfaceHex, isDarkCanvas);
  const warnBg = isDarkCanvas ? toRgba('#F59E0B', 0.2) : toRgba('#FEF3C7', 0.88);
  const warnInk = pickReadableAccentLink('#B45309', surfaceHex, isDarkCanvas);
  const badgeSurface = isDarkCanvas
    ? mixColors(surfaceHex, '#FFFFFF', 0.08)
    : mixColors(surfaceHex, '#FFFFFF', 0.55);

  const ambientGlowA = toRgba(accentHex, isDarkCanvas ? 0.16 : 0.09);
  const ambientGlowB = toRgba(accentSecondaryHex, isDarkCanvas ? 0.14 : 0.08);

  const cssVars: Record<string, string> = {
    '--bmx-canvas': canvasHex,
    '--bmx-surface': surfaceHex,
    '--bmx-surface-alt': surfaceAltHex,
    '--bmx-surface-inset': surfaceInsetHex,
    '--bmx-sidebar-bg': sidebarSurfaceHex,
    '--bmx-badge-bg': badgeSurface,
    '--bmx-shadow-light': shadowLight,
    '--bmx-shadow-dark': shadowDark,
    '--bmx-neu-raised': neuRaised,
    '--bmx-neu-raised-hover': neuRaisedHover,
    '--bmx-neu-inset': neuInset,
    '--bmx-neu-sm': neuSoftSm,
    '--bmx-border-light': borderSoft,
    '--bmx-border-subtle': borderSubtle,
    '--bmx-ink': inkPrimary,
    '--bmx-ink-muted': inkMuted,
    '--bmx-accent': accentFillPrimary,
    '--bmx-accent-secondary': accentFillSecondary,
    '--bmx-accent-raw': accentHex,
    '--bmx-accent-ink': accentLinkInk,
    '--bmx-on-accent': onAccentInk,
    '--bmx-on-accent-muted': onAccentMuted,
    '--bmx-accent-soft': toRgba(accentHex, isDarkCanvas ? 0.2 : 0.12),
    '--bmx-accent-ring': toRgba(accentHex, isDarkCanvas ? 0.45 : 0.28),
    '--bmx-scroll-thumb': toRgba(accentLinkInk, 0.28),
    '--bmx-scroll-thumb-hover': toRgba(accentSecondaryHex, 0.55),
    '--bmx-scrim': isDarkCanvas ? 'rgba(4, 6, 12, 0.65)' : 'rgba(15, 23, 42, 0.24)',
    '--bmx-ambient-a': ambientGlowA,
    '--bmx-ambient-b': ambientGlowB,
    '--bmx-success-bg': successBg,
    '--bmx-success-ink': successInk,
    '--bmx-danger-bg': dangerBg,
    '--bmx-danger-ink': dangerInk,
    '--bmx-warn-bg': warnBg,
    '--bmx-warn-ink': warnInk,
    '--bmx-scheme': isDarkCanvas ? 'dark' : 'light',
  };

  return {
    input: {
      presetKey: rawInput.presetKey,
      canvasHex,
      accentHex,
      accentSecondaryHex,
    },
    cssVars,
    diagnostics: {
      isDarkCanvas,
      bodyContrast,
      mutedContrast,
      accentContrast,
      accentLinkContrast,
      wcagBodyGrade: bodyContrast >= 7.0 ? 'AAA' : 'AA',
    },
  };
}
