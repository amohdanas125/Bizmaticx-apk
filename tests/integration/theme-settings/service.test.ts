import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import { AppError } from '@/lib/api-error';
import { DEFAULT_THEME_CONFIG, getRelativeLuminance } from '@/lib/theme/color-engine';
import { listAuditLogs, seedOwnerAccount, createUserByAdmin } from '@/modules/identity-access/service';
import type { AuthContext } from '@/modules/identity-access/types';
import {
  getActiveThemeConfig,
  updateThemeConfigBySuperAdmin,
} from '@/modules/theme-settings/service';

describe('theme-settings/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

  async function seedActors() {
    const owner = await seedOwnerAccount(handle.db, {
      name: 'Owner User',
      email: 'owner@bizmaticx.com',
      password: 'OwnerStrongPassword!2026',
    });
    const ownerCtx: AuthContext = {
      sessionId: 'sess-owner',
      userId: owner.id,
      role: 'super_admin',
      clientId: null,
      username: owner.username,
      name: owner.name,
      mustChangePassword: false,
      mfaEnabled: false,
      mfaVerified: true,
    };

    const manager = await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Manager User',
      username: 'mgr_user',
      role: 'admin_manager',
      temporaryPassword: 'ManagerPassword!2026',
    });
    const managerCtx: AuthContext = {
      sessionId: 'sess-mgr',
      userId: manager.user.id,
      role: 'admin_manager',
      clientId: null,
      username: manager.user.username,
      name: manager.user.name,
      mustChangePassword: false,
      mfaEnabled: false,
      mfaVerified: true,
    };

    return { ownerCtx, managerCtx };
  }

  it('returns Soft Pearl Indigo defaults when no DB override is stored', async () => {
    const current = await getActiveThemeConfig(handle.db);
    expect(current.presetKey).toBe(DEFAULT_THEME_CONFIG.presetKey);
    expect(current.canvasHex).toBe('#E9EEF6');
    expect(current.computed.diagnostics.bodyContrast).toBeGreaterThanOrEqual(7.0);
  });

  it('restricts theme customization strictly to super_admin and auto-adapts ink with audit trail', async () => {
    const { ownerCtx, managerCtx } = await seedActors();

    await expect(
      updateThemeConfigBySuperAdmin(handle.db, managerCtx, {
        presetKey: 'obsidian_indigo',
        canvasHex: '#1E2436',
        accentHex: '#6366F1',
      }),
    ).rejects.toMatchObject({ status: 403 } satisfies Partial<AppError>);

    const updated = await updateThemeConfigBySuperAdmin(handle.db, ownerCtx, {
      presetKey: 'custom',
      canvasHex: '#181E2B',
      accentHex: '#FACC15',
      accentSecondaryHex: '#10B981',
    });

    expect(updated.canvasHex).toBe('#181E2B');
    expect(updated.computed.diagnostics.isDarkCanvas).toBe(true);
    expect(getRelativeLuminance(updated.computed.cssVars['--bmx-ink'])).toBeGreaterThan(0.8);
    expect(updated.computed.diagnostics.accentContrast).toBeGreaterThanOrEqual(4.5);

    const reloaded = await getActiveThemeConfig(handle.db);
    expect(reloaded.canvasHex).toBe('#181E2B');
    expect(reloaded.accentHex).toBe('#FACC15');

    const logs = await listAuditLogs(handle.db, ownerCtx, { page: 1, pageSize: 20 });
    expect(logs.items.some((l) => l.action === 'theme.updated')).toBe(true);
  });
});
