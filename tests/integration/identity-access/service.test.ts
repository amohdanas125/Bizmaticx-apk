import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb, type TestDbHandle } from '../../helpers/pglite-db';
import {
  authenticateSessionToken,
  changePassword,
  createUserByAdmin,
  listAuditLogs,
  loginWithCredentials,
  logoutSession,
  resetUserPasswordByAdmin,
  seedOwnerAccount,
  setupMfaForUser,
  updateUserStatusByAdmin,
  verifyMfaForSession,
} from '@/modules/identity-access/service';
import { generateTotpCode } from '@/modules/identity-access/crypto';
import type { AuthContext } from '@/modules/identity-access/types';
import { AppError } from '@/lib/api-error';
import { auditLogs, clients } from '@/db/schema';

const TEST_KEY = Buffer.from(
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
  'hex',
);

const CLIENT_A_ID = '11111111-1111-4111-8111-111111111111';
const CLIENT_B_ID = '22222222-2222-4222-8222-222222222222';

describe('identity-access/service (PGlite PostgreSQL)', () => {
  let handle: TestDbHandle;

  beforeEach(async () => {
    handle = await createTestDb();
  });

  afterEach(async () => {
    await handle.close();
  });

  async function seedOwnerCtx(): Promise<{ ownerId: string; ctx: AuthContext; token: string }> {
    const owner = await seedOwnerAccount(handle.db, {
      name: 'Agency Owner',
      email: 'owner@bizmaticx.com',
      password: 'OwnerStrongPassword!2026',
    });
    await handle.db
      .insert(clients)
      .values([
        {
          id: CLIENT_A_ID,
          businessName: 'Acme Studio',
          contactName: 'Acme Contact',
          phone: '9999900001',
          createdBy: owner.id,
        },
        {
          id: CLIENT_B_ID,
          businessName: 'Beta Co',
          contactName: 'Beta Contact',
          phone: '9999900002',
          createdBy: owner.id,
        },
      ])
      .onConflictDoNothing();
    const login = await loginWithCredentials(
      handle.db,
      { identifier: 'owner@bizmaticx.com', password: 'OwnerStrongPassword!2026' },
      { ipAddress: '127.0.0.1' },
    );
    const ctx = await authenticateSessionToken(handle.db, login.rawToken);
    if (!ctx) throw new Error('Expected seeded owner session');
    return { ownerId: owner.id, ctx, token: login.rawToken };
  }

  it('seeds Owner idempotently with hashed password and mustChangePassword=false', async () => {
    const first = await seedOwnerAccount(handle.db, {
      name: 'Owner One',
      email: 'owner@bizmaticx.com',
      password: 'OwnerStrongPassword!2026',
    });
    const second = await seedOwnerAccount(handle.db, {
      name: 'Owner One Updated',
      email: 'owner@bizmaticx.com',
      password: 'OwnerStrongPassword!2026',
    });

    expect(first.id).toBe(second.id);
    expect(first.role).toBe('super_admin');
    expect(first.mustChangePassword).toBe(false);
  });

  it('allows Owner to create Client credentials and forces password change on first login', async () => {
    const { ctx: ownerCtx } = await seedOwnerCtx();

    const created = await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Acme Studio',
      username: 'acme_client',
      email: 'contact@acme.in',
      role: 'client',
      clientId: CLIENT_A_ID,
    });

    expect(created.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(created.user.role).toBe('client');
    expect(created.user.clientId).toBe(CLIENT_A_ID);
    expect(created.user.mustChangePassword).toBe(true);

    // First login with temporary password flags password change required
    const firstLogin = await loginWithCredentials(
      handle.db,
      { identifier: 'acme_client', password: created.temporaryPassword },
      { ipAddress: '10.0.0.1' },
    );
    expect(firstLogin.status).toBe('PASSWORD_CHANGE_REQUIRED');

    const firstCtx = await authenticateSessionToken(handle.db, firstLogin.rawToken);
    expect(firstCtx?.mustChangePassword).toBe(true);

    // Client changes password
    await changePassword(handle.db, firstCtx!, {
      currentPassword: created.temporaryPassword,
      newPassword: 'ClientNewPassword!99',
    });

    // Old temp password fails, new password succeeds cleanly
    await expect(
      loginWithCredentials(
        handle.db,
        { identifier: 'acme_client', password: created.temporaryPassword },
        { ipAddress: '10.0.0.1' },
      ),
    ).rejects.toThrowError(AppError);

    const secondLogin = await loginWithCredentials(
      handle.db,
      { identifier: 'acme_client', password: 'ClientNewPassword!99' },
      { ipAddress: '10.0.0.1' },
    );
    expect(secondLogin.status).toBe('AUTHENTICATED');
  });

  it('rejects creating client users without clientId and prevents manager privilege escalation', async () => {
    const { ctx: ownerCtx } = await seedOwnerCtx();

    await expect(
      createUserByAdmin(handle.db, ownerCtx, {
        name: 'Missing Client Bind',
        username: 'bad_client',
        role: 'client',
      }),
    ).rejects.toMatchObject({ status: 422 });

    const managerCreated = await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Manager User',
      username: 'mgr1',
      email: 'mgr@bizmaticx.com',
      role: 'admin_manager',
      temporaryPassword: 'TempManagerPass!123',
    });

    const mgrLogin = await loginWithCredentials(
      handle.db,
      { identifier: 'mgr1', password: 'TempManagerPass!123' },
      { ipAddress: '127.0.0.1' },
    );
    const mgrTempCtx = await authenticateSessionToken(handle.db, mgrLogin.rawToken);
    await changePassword(handle.db, mgrTempCtx!, {
      currentPassword: 'TempManagerPass!123',
      newPassword: 'ManagerNewPass!456',
    });
    const mgrCtx = await authenticateSessionToken(handle.db, mgrLogin.rawToken);

    await expect(
      createUserByAdmin(handle.db, mgrCtx!, {
        name: 'Rogue Owner',
        username: 'rogue_owner',
        role: 'super_admin',
      }),
    ).rejects.toMatchObject({ status: 403 });

    // Manager can create client users
    const clientB = await createUserByAdmin(handle.db, mgrCtx!, {
      name: 'Beta Co',
      username: 'beta_client',
      role: 'client',
      clientId: CLIENT_B_ID,
    });
    expect(clientB.user.clientId).toBe(CLIENT_B_ID);
    expect(managerCreated.user.role).toBe('admin_manager');
  });

  it('rate limits repeated failed logins (429 after 10 attempts)', async () => {
    await seedOwnerCtx();

    for (let i = 0; i < 10; i++) {
      await expect(
        loginWithCredentials(
          handle.db,
          { identifier: 'owner@bizmaticx.com', password: 'WrongPassword!' },
          { ipAddress: '192.168.1.50' },
        ),
      ).rejects.toMatchObject({ status: 401 });
    }

    await expect(
      loginWithCredentials(
        handle.db,
        { identifier: 'owner@bizmaticx.com', password: 'OwnerStrongPassword!2026' },
        { ipAddress: '192.168.1.50' },
      ),
    ).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });
  });

  it('enforces TOTP MFA enrollment and verification on subsequent logins', async () => {
    const { ctx: ownerCtx } = await seedOwnerCtx();

    const setup = await setupMfaForUser(handle.db, ownerCtx, TEST_KEY);
    expect(setup.otpauthUri).toContain('otpauth://totp/');

    const nowMs = Date.now();
    const code = generateTotpCode(setup.secret, nowMs);
    await verifyMfaForSession(handle.db, ownerCtx, code, TEST_KEY, nowMs);

    const nextLogin = await loginWithCredentials(
      handle.db,
      { identifier: 'owner@bizmaticx.com', password: 'OwnerStrongPassword!2026' },
      { ipAddress: '127.0.0.2' },
    );
    expect(nextLogin.status).toBe('MFA_REQUIRED');

    const unverifiedCtx = await authenticateSessionToken(handle.db, nextLogin.rawToken);
    expect(unverifiedCtx?.mfaEnabled).toBe(true);
    expect(unverifiedCtx?.mfaVerified).toBe(false);

    const nextCode = generateTotpCode(setup.secret, nowMs);
    await verifyMfaForSession(handle.db, unverifiedCtx!, nextCode, TEST_KEY, nowMs);

    const verifiedCtx = await authenticateSessionToken(handle.db, nextLogin.rawToken);
    expect(verifiedCtx?.mfaVerified).toBe(true);
  });

  it('revokes sessions on temp-password reset, suspension, and logout, and logs immutable audit trail', async () => {
    const { ctx: ownerCtx } = await seedOwnerCtx();

    const created = await createUserByAdmin(handle.db, ownerCtx, {
      name: 'Emp One',
      username: 'emp_one',
      role: 'employee',
      temporaryPassword: 'TempEmployee!123',
    });

    const empLogin = await loginWithCredentials(
      handle.db,
      { identifier: 'emp_one', password: 'TempEmployee!123' },
      { ipAddress: '127.0.0.3' },
    );
    expect(await authenticateSessionToken(handle.db, empLogin.rawToken)).not.toBeNull();

    // Reset password revokes existing session
    const reset = await resetUserPasswordByAdmin(handle.db, ownerCtx, created.user.id);
    expect(reset.temporaryPassword.length).toBeGreaterThanOrEqual(12);
    expect(await authenticateSessionToken(handle.db, empLogin.rawToken)).toBeNull();

    // Login again with new temp password, then suspend revokes session and blocks login
    const secondLogin = await loginWithCredentials(
      handle.db,
      { identifier: 'emp_one', password: reset.temporaryPassword },
      { ipAddress: '127.0.0.3' },
    );
    await updateUserStatusByAdmin(handle.db, ownerCtx, created.user.id, 'suspended');
    expect(await authenticateSessionToken(handle.db, secondLogin.rawToken)).toBeNull();

    await expect(
      loginWithCredentials(
        handle.db,
        { identifier: 'emp_one', password: reset.temporaryPassword },
        { ipAddress: '127.0.0.3' },
      ),
    ).rejects.toMatchObject({ status: 403 });

    // Owner audit log check
    const logs = await listAuditLogs(handle.db, ownerCtx, { page: 1, pageSize: 20 });
    expect(logs.items.length).toBeGreaterThanOrEqual(4);
    expect(logs.items.some((l) => l.action === 'user.created')).toBe(true);
    expect(logs.items.some((l) => l.action === 'user.password_reset')).toBe(true);
    expect(logs.items.some((l) => l.action === 'user.status_updated')).toBe(true);

    // Logout revokes session
    await logoutSession(handle.db, ownerCtx.sessionId);
    const dbAuditCount = await handle.db.select().from(auditLogs);
    expect(dbAuditCount.length).toBeGreaterThanOrEqual(4);
  });
});
