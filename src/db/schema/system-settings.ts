import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { users } from './identity';

export const portalThemeSettings = pgTable('portal_theme_settings', {
  id: text('id').primaryKey(),
  presetKey: text('preset_key').notNull(),
  canvasHex: text('canvas_hex').notNull(),
  accentHex: text('accent_hex').notNull(),
  accentSecondaryHex: text('accent_secondary_hex').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
