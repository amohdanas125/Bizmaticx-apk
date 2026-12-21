import { describe, expect, it } from 'vitest';
import {
  THEME_PRESETS,
  computeNeumorphicTheme,
  getContrastRatio,
  getRelativeLuminance,
  normalizeHexColor,
} from '@/lib/theme/color-engine';

describe('theme/color-engine (Neumorphism & WCAG Auto-Contrast)', () => {
  it('normalizes 3-char and 6-char hex codes cleanly', () => {
    expect(normalizeHexColor('#abc')).toBe('#AABBCC');
    expect(normalizeHexColor(' 4f46e5 ')).toBe('#4F46E5');
    expect(() => normalizeHexColor('#12345')).toThrow();
  });

  it('computes accurate relative luminance and WCAG contrast boundaries', () => {
    expect(getRelativeLuminance('#000000')).toBe(0);
    expect(getRelativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(getContrastRatio('#FFFFFF', '#000000')).toBe(21);
    expect(getContrastRatio('#4F46E5', '#4F46E5')).toBe(1);
  });

  it('enforces readable body, muted, link, and on-accent contrast across all presets', () => {
    for (const preset of THEME_PRESETS) {
      const theme = computeNeumorphicTheme(preset);
      expect(theme.diagnostics.bodyContrast).toBeGreaterThanOrEqual(7.0);
      expect(theme.diagnostics.mutedContrast).toBeGreaterThanOrEqual(4.5);
      expect(theme.diagnostics.accentLinkContrast).toBeGreaterThanOrEqual(4.5);
      expect(theme.diagnostics.accentContrast).toBeGreaterThanOrEqual(4.5);
      expect(theme.cssVars['--bmx-scheme']).toBe(preset.mode);
    }

    const keys = THEME_PRESETS.map((p) => p.presetKey);
    expect(keys).toEqual(
      expect.arrayContaining([
        'linen_oxford',
        'ivory_cerulean',
        'parchment_terracotta',
        'midnight_aqua',
      ]),
    );
  });

  it('switches automatically to light typography on dark backgrounds and dark ink on bright yellow accents', () => {
    const darkTheme = computeNeumorphicTheme({
      presetKey: 'custom',
      canvasHex: '#181B28',
      accentHex: '#FACC15',
      accentSecondaryHex: '#34D399',
    });

    expect(darkTheme.diagnostics.isDarkCanvas).toBe(true);
    expect(getRelativeLuminance(darkTheme.cssVars['--bmx-ink'])).toBeGreaterThan(0.8);
    expect(darkTheme.cssVars['--bmx-on-accent']).not.toBe('#FFFFFF');
    expect(darkTheme.diagnostics.accentContrast).toBeGreaterThanOrEqual(7.0);
    expect(darkTheme.diagnostics.accentLinkContrast).toBeGreaterThanOrEqual(4.5);
  });

  it('handles pure white and pure black extremes while preserving dual shadow depth', () => {
    const pureWhite = computeNeumorphicTheme({
      presetKey: 'custom',
      canvasHex: '#FFFFFF',
      accentHex: '#4F46E5',
    });
    expect(pureWhite.diagnostics.isDarkCanvas).toBe(false);
    expect(pureWhite.cssVars['--bmx-surface']).not.toBe('#FFFFFF');
    expect(pureWhite.diagnostics.bodyContrast).toBeGreaterThanOrEqual(7.0);

    const pureBlack = computeNeumorphicTheme({
      presetKey: 'custom',
      canvasHex: '#000000',
      accentHex: '#10B981',
    });
    expect(pureBlack.diagnostics.isDarkCanvas).toBe(true);
    expect(pureBlack.cssVars['--bmx-surface']).not.toBe('#000000');
    expect(pureBlack.diagnostics.bodyContrast).toBeGreaterThanOrEqual(7.0);
  });
});
