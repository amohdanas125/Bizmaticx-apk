import type { ComputedNeumorphicTheme } from '@/lib/theme/color-engine';

export interface PortalThemeRecord {
  presetKey: string;
  canvasHex: string;
  accentHex: string;
  accentSecondaryHex: string;
  updatedBy: string | null;
  updatedAt: Date | null;
  computed: ComputedNeumorphicTheme;
}

export interface UpdatePortalThemeInput {
  presetKey: string;
  canvasHex: string;
  accentHex: string;
  accentSecondaryHex?: string | null;
}
