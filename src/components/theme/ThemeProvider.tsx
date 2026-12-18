'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  computeNeumorphicTheme,
  type ComputedNeumorphicTheme,
  type ThemeColorInput,
} from '@/lib/theme/color-engine';
import type { PortalThemeRecord } from '@/modules/theme-settings/types';

interface ThemeContextValue {
  savedTheme: ThemeColorInput;
  previewInput: ThemeColorInput | null;
  activeComputed: ComputedNeumorphicTheme;
  isPreviewing: boolean;
  setPreviewTheme: (input: ThemeColorInput | null) => void;
  commitSavedTheme: (record: PortalThemeRecord) => void;
}

const PortalThemeContext = createContext<ThemeContextValue | null>(null);

function applyCssVarsToDocument(computed: ComputedNeumorphicTheme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(computed.cssVars)) {
    root.style.setProperty(key, value);
  }
  const scheme = computed.diagnostics.isDarkCanvas ? 'dark' : 'light';
  root.setAttribute('data-theme-scheme', scheme);
  root.style.colorScheme = scheme;

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', computed.input.canvasHex);
  }
}

export function ThemeProvider({
  initialTheme,
  children,
}: {
  initialTheme: PortalThemeRecord;
  children: ReactNode;
}) {
  const [savedTheme, setSavedTheme] = useState<ThemeColorInput>(() => ({
    presetKey: initialTheme.presetKey,
    canvasHex: initialTheme.canvasHex,
    accentHex: initialTheme.accentHex,
    accentSecondaryHex: initialTheme.accentSecondaryHex,
  }));
  const [previewInput, setPreviewInput] = useState<ThemeColorInput | null>(null);

  const effectiveInput = previewInput ?? savedTheme;
  const activeComputed = useMemo(
    () => computeNeumorphicTheme(effectiveInput),
    [effectiveInput],
  );

  useEffect(() => {
    applyCssVarsToDocument(activeComputed);
  }, [activeComputed]);

  const setPreviewTheme = useCallback((input: ThemeColorInput | null) => {
    setPreviewInput(input);
  }, []);

  const commitSavedTheme = useCallback((record: PortalThemeRecord) => {
    setSavedTheme({
      presetKey: record.presetKey,
      canvasHex: record.canvasHex,
      accentHex: record.accentHex,
      accentSecondaryHex: record.accentSecondaryHex,
    });
    setPreviewInput(null);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      savedTheme,
      previewInput,
      activeComputed,
      isPreviewing: previewInput !== null,
      setPreviewTheme,
      commitSavedTheme,
    }),
    [savedTheme, previewInput, activeComputed, setPreviewTheme, commitSavedTheme],
  );

  return <PortalThemeContext.Provider value={value}>{children}</PortalThemeContext.Provider>;
}

export function usePortalTheme(): ThemeContextValue {
  const ctx = useContext(PortalThemeContext);
  if (!ctx) {
    throw new Error('usePortalTheme must be used inside ThemeProvider');
  }
  return ctx;
}
