import { eq } from 'drizzle-orm';
import type { DbExecutor } from '@/db';
import { portalThemeSettings } from '@/db/schema';
import { DEFAULT_THEME_CONFIG, computeNeumorphicTheme } from '@/lib/theme/color-engine';
import { recordAuditLog } from '@/modules/identity-access/audit';
import { assertHasRole } from '@/modules/identity-access/guards';
import type { AuthContext, RequestMetadata } from '@/modules/identity-access/types';
import type { PortalThemeRecord, UpdatePortalThemeInput } from './types';

const THEME_SINGLETON_ID = 'default';

export function buildDefaultPortalThemeRecord(): PortalThemeRecord {
  const computed = computeNeumorphicTheme(DEFAULT_THEME_CONFIG);
  return {
    presetKey: computed.input.presetKey,
    canvasHex: computed.input.canvasHex,
    accentHex: computed.input.accentHex,
    accentSecondaryHex: computed.input.accentSecondaryHex,
    updatedBy: null,
    updatedAt: null,
    computed,
  };
}

export async function getActiveThemeConfig(db: DbExecutor): Promise<PortalThemeRecord> {
  const [row] = await db
    .select()
    .from(portalThemeSettings)
    .where(eq(portalThemeSettings.id, THEME_SINGLETON_ID))
    .limit(1);

  if (!row) {
    return buildDefaultPortalThemeRecord();
  }

  const computed = computeNeumorphicTheme({
    presetKey: row.presetKey,
    canvasHex: row.canvasHex,
    accentHex: row.accentHex,
    accentSecondaryHex: row.accentSecondaryHex,
  });

  return {
    presetKey: row.presetKey,
    canvasHex: computed.input.canvasHex,
    accentHex: computed.input.accentHex,
    accentSecondaryHex: computed.input.accentSecondaryHex,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt,
    computed,
  };
}

export async function updateThemeConfigBySuperAdmin(
  db: DbExecutor,
  ctx: AuthContext,
  input: UpdatePortalThemeInput,
  meta?: RequestMetadata,
): Promise<PortalThemeRecord> {
  assertHasRole(ctx, ['super_admin']);

  const previous = await getActiveThemeConfig(db).catch(() => buildDefaultPortalThemeRecord());
  const computed = computeNeumorphicTheme(input);
  const now = new Date();

  await db
    .insert(portalThemeSettings)
    .values({
      id: THEME_SINGLETON_ID,
      presetKey: computed.input.presetKey,
      canvasHex: computed.input.canvasHex,
      accentHex: computed.input.accentHex,
      accentSecondaryHex: computed.input.accentSecondaryHex,
      updatedBy: ctx.userId,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: portalThemeSettings.id,
      set: {
        presetKey: computed.input.presetKey,
        canvasHex: computed.input.canvasHex,
        accentHex: computed.input.accentHex,
        accentSecondaryHex: computed.input.accentSecondaryHex,
        updatedBy: ctx.userId,
        updatedAt: now,
      },
    });

  await recordAuditLog(db, {
    actorUserId: ctx.userId,
    action: 'theme.updated',
    entityType: 'portal_theme_settings',
    entityId: THEME_SINGLETON_ID,
    beforeJson: {
      presetKey: previous.presetKey,
      canvasHex: previous.canvasHex,
      accentHex: previous.accentHex,
      accentSecondaryHex: previous.accentSecondaryHex,
    },
    afterJson: {
      presetKey: computed.input.presetKey,
      canvasHex: computed.input.canvasHex,
      accentHex: computed.input.accentHex,
      accentSecondaryHex: computed.input.accentSecondaryHex,
    },
    metadataJson: meta ? { ipAddress: meta.ipAddress, userAgent: meta.userAgent } : null,
  });

  return {
    presetKey: computed.input.presetKey,
    canvasHex: computed.input.canvasHex,
    accentHex: computed.input.accentHex,
    accentSecondaryHex: computed.input.accentSecondaryHex,
    updatedBy: ctx.userId,
    updatedAt: now,
    computed,
  };
}
