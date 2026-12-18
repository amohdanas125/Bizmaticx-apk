import { z } from 'zod';
import { normalizeHexColor } from '@/lib/theme/color-engine';

const HexField = z
  .string()
  .trim()
  .regex(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'Must be a valid #RRGGBB hex color')
  .transform((val) => normalizeHexColor(val));

export const UpdateThemeSchema = z.object({
  presetKey: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9_-]+$/i, 'Invalid preset key')
    .default('custom'),
  canvasHex: HexField,
  accentHex: HexField,
  accentSecondaryHex: HexField.nullable().optional(),
});
