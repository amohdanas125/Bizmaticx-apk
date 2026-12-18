import { and, desc, eq, gt, isNull, ne, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import { auditLogs, sessions, users } from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { recordAuditLog } from './audit';
import {
  buildTotpUri,
  burnPasswordCheckTiming,
  decryptMfaSecret,
  encryptMfaSecret,
  generateTemporaryPassword,
  generateTotpSecret,
  hashPassword,
  hashToken,
  verifyPassword,
  verifyTotpCode,
} from './crypto';
import { assertHasRole, requireOwnerApproval } from './guards';
import { assertNotRateLimited, clearRateLimit, recordRateLimitHit } from './rate-limiter';
import { createSession, revokeSessionById, revokeUserSessions } from './session';
import type { AuthContext, RequestMetadata, Role, SafeUser, UserStatus } from './types';

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_PER_IDENTIFIER = 10;
const LOGIN_MAX_PER_IP = 30;

function toSafeUser(row: typeof users.$inferSelect): SafeUser {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    email: row.email,
    phone: row.phone,
    role: row.role,
    mustChangePassword: row.mustChangePassword,
    mfaEnabled: row.mfaEnabled,
    clientId: row.clientId,
    status: row.status,
    lastLoginAt: row.lastLoginAt,
    createdAt: row.createdAt,
  };
}

function normalizeIdentifier(value: string): string {
  return value.trim().toLowerCase();
}

function getPgErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string') return code;
  const cause = (err as { cause?: unknown }).cause;
  if (cause && typeof cause === 'object') {
    const causeCode = (cause as { code?: unknown }).code;
    if (typeof causeCode === 'string') return causeCode;
  }
  return null;
}

function isPgUniqueViolation(err: unknown): boolean {
  return getPgErrorCode(err) === '23505';
}

function isPgForeignKeyViolation(err: unknown): boolean {
  return getPgErrorCode(err) === '23503';
}

export async function seedOwnerAccount(
  db: AppDatabase,
  input: { name: string; email: string; password: string },
): Promise<SafeUser> {
  const email = normalizeIdentifier(input.email);
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(users)
      .where(or(eq(users.username, email), eq(users.email, email)))
      .limit(1);

    const existing = existingRows[0];
    if (existing) {
      const [updated] = await tx
        .update(users)
        .set({
          name: input.name.trim(),
          username: email,
          email,
          role: 'super_admin',
          passwordHash,
          mustChangePassword: false,
          status: 'active',
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();

      await recordAuditLog(tx, {
        actorUserId: updated.id,
        action: 'user.owner_seeded',
        entityType: 'user',
        entityId: updated.id,
        beforeJson: { role: existing.role, status: existing.status },
        afterJson: { role: updated.role, status: updated.status, mode: 'updated' },
      });

      return toSafeUser(updated);
    }

    const [created] = await tx
      .insert(users)
      .values({
        name: input.name.trim(),
        username: email,
        email,
        role: 'super_admin',
        passwordHash,
        mustChangePassword: false,
        status: 'active',
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: created.id,
      action: 'user.owner_seeded',
      entityType: 'user',
      entityId: created.id,
      afterJson: { role: created.role, status: created.status, mode: 'created' },
    });

    return toSafeUser(created);
  });
}

export type LoginResultStatus = 'AUTHENTICATED' | 'PASSWORD_CHANGE_REQUIRED' | 'MFA_REQUIRED';

export async function loginWithCredentials(
  db: AppDatabase,
  input: { identifier: string; password: string },
  meta: RequestMetadata = {},
): Promise<{
  status: LoginResultStatus;
  rawToken: string;
  expiresAt: Date;
  user: SafeUser;
}> {
  const normalized = normalizeIdentifier(input.identifier);
  const idKey = `login:id:${normalized}`;
  const ipKey = meta.ipAddress ? `login:ip:${meta.ipAddress}` : null;

  await assertNotRateLimited(db, idKey, LOGIN_MAX_PER_IDENTIFIER);
  if (ipKey) {
    await assertNotRateLimited(db, ipKey, LOGIN_MAX_PER_IP);
  }

  const found = await db
    .select()
    .from(users)
    .where(or(eq(users.username, normalized), eq(users.email, normalized)))
    .limit(1);

  const user = found[0];
  if (!user) {
    await burnPasswordCheckTiming(input.password);
    await recordRateLimitHit(db, idKey, LOGIN_MAX_PER_IDENTIFIER, LOGIN_WINDOW_MS);
    if (ipKey) {
      await recordRateLimitHit(db, ipKey, LOGIN_MAX_PER_IP, LOGIN_WINDOW_MS);
    }
    await recordAuditLog(db, {
      actorUserId: null,
      action: 'auth.login_failed',
      entityType: 'user',
      entityId: normalized,
      metadataJson: { reason: 'unknown_user', ipAddress: meta.ipAddress ?? null },
    });
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid User ID or password');
  }

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) {
    await recordRateLimitHit(db, idKey, LOGIN_MAX_PER_IDENTIFIER, LOGIN_WINDOW_MS);
    if (ipKey) {
      await recordRateLimitHit(db, ipKey, LOGIN_MAX_PER_IP, LOGIN_WINDOW_MS);
    }
    await recordAuditLog(db, {
      actorUserId: user.id,
      action: 'auth.login_failed',
      entityType: 'user',
      entityId: user.id,
      metadataJson: { reason: 'wrong_password', ipAddress: meta.ipAddress ?? null },
    });
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid User ID or password');
  }

  if (user.status !== 'active') {
    await recordAuditLog(db, {
      actorUserId: user.id,
      action: 'auth.login_blocked_suspended',
      entityType: 'user',
      entityId: user.id,
      metadataJson: { ipAddress: meta.ipAddress ?? null },
    });
    throw new AppError(403, 'FORBIDDEN', 'Account is suspended. Please contact your administrator.');
  }

  await clearRateLimit(db, idKey);

  const sessionResult = await db.transaction(async (tx) => {
    const now = new Date();
    await tx.update(users).set({ lastLoginAt: now, updatedAt: now }).where(eq(users.id, user.id));

    const session = await createSession(tx, {
      userId: user.id,
      mfaVerified: false,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      now,
    });

    await recordAuditLog(tx, {
      actorUserId: user.id,
      action: 'auth.login_success',
      entityType: 'session',
      entityId: session.sessionId,
      metadataJson: { ipAddress: meta.ipAddress ?? null, userAgent: meta.userAgent ?? null },
    });

    return session;
  });

  const status: LoginResultStatus = user.mustChangePassword
    ? 'PASSWORD_CHANGE_REQUIRED'
    : user.mfaEnabled
      ? 'MFA_REQUIRED'
      : 'AUTHENTICATED';

  return {
    status,
    rawToken: sessionResult.rawToken,
    expiresAt: sessionResult.expiresAt,
    user: toSafeUser(user),
  };
}

export async function authenticateSessionToken(
  db: AppDatabase,
  rawToken: string,
  now = new Date(),
): Promise<AuthContext | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);

  const rows = await db
    .select({
      sessionId: sessions.id,
      mfaVerified: sessions.mfaVerified,
      userId: users.id,
      username: users.username,
      name: users.name,
      role: users.role,
      clientId: users.clientId,
      mustChangePassword: users.mustChangePassword,
      mfaEnabled: users.mfaEnabled,
      status: users.status,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
        eq(users.status, 'active'),
      ),
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;

  return {
    userId: row.userId,
    username: row.username,
    name: row.name,
    role: row.role,
    clientId: row.clientId,
    mustChangePassword: row.mustChangePassword,
    mfaEnabled: row.mfaEnabled,
    mfaVerified: row.mfaVerified,
    sessionId: row.sessionId,
  };
}

export async function logoutSession(db: AppDatabase, sessionId: string): Promise<void> {
  await revokeSessionById(db, sessionId);
}

export async function changePassword(
  db: AppDatabase,
  ctx: AuthContext,
  input: { currentPassword: string; newPassword: string },
): Promise<void> {
  if (input.newPassword.length < 8) {
    throw new AppError(422, 'VALIDATION_ERROR', 'New password must be at least 8 characters');
  }
  if (input.newPassword === input.currentPassword) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'New password must be different from your current password',
    );
  }

  const rows = await db.select().from(users).where(eq(users.id, ctx.userId)).limit(1);
  const user = rows[0];
  if (!user) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const validCurrent = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!validCurrent) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Current password is incorrect');
  }

  const nextHash = await hashPassword(input.newPassword);
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        passwordHash: nextHash,
        mustChangePassword: false,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    await recordAuditLog(tx, {
      actorUserId: user.id,
      action: 'auth.password_changed',
      entityType: 'user',
      entityId: user.id,
      beforeJson: { mustChangePassword: user.mustChangePassword },
      afterJson: { mustChangePassword: false },
    });
  });
}

export async function setupMfaForUser(
  db: AppDatabase,
  ctx: AuthContext,
  encryptionKey: Buffer,
): Promise<{ secret: string; otpauthUri: string }> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee']);

  const secret = generateTotpSecret();
  const encrypted = encryptMfaSecret(secret, encryptionKey);

  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({
        mfaSecretEncrypted: encrypted,
        updatedAt: new Date(),
      })
      .where(eq(users.id, ctx.userId));

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'auth.mfa_setup_initiated',
      entityType: 'user',
      entityId: ctx.userId,
    });
  });

  return {
    secret,
    otpauthUri: buildTotpUri({
      secret,
      accountName: ctx.username,
      issuer: 'BizmaticX',
    }),
  };
}

export async function verifyMfaForSession(
  db: AppDatabase,
  ctx: AuthContext,
  code: string,
  encryptionKey: Buffer,
  nowMs = Date.now(),
): Promise<void> {
  if (ctx.mustChangePassword) {
    throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'Change your temporary password first');
  }

  const rows = await db.select().from(users).where(eq(users.id, ctx.userId)).limit(1);
  const user = rows[0];
  if (!user || !user.mfaSecretEncrypted) {
    throw new AppError(400, 'BAD_REQUEST', 'MFA has not been initialized for this account');
  }

  const secret = decryptMfaSecret(user.mfaSecretEncrypted, encryptionKey);
  if (!verifyTotpCode(secret, code, nowMs)) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Invalid verification code');
  }

  await db.transaction(async (tx) => {
    if (!user.mfaEnabled) {
      await tx
        .update(users)
        .set({ mfaEnabled: true, updatedAt: new Date() })
        .where(eq(users.id, user.id));
    }
    await tx
      .update(sessions)
      .set({ mfaVerified: true })
      .where(eq(sessions.id, ctx.sessionId));

    await recordAuditLog(tx, {
      actorUserId: user.id,
      action: 'auth.mfa_verified',
      entityType: 'session',
      entityId: ctx.sessionId,
    });
  });
}

export async function createUserByAdmin(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    name: string;
    username: string;
    email?: string | null;
    phone?: string | null;
    role: Role;
    clientId?: string | null;
    temporaryPassword?: string;
  },
): Promise<{ user: SafeUser; temporaryPassword: string }> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  if (ctx.role === 'admin_manager' && (input.role === 'super_admin' || input.role === 'admin_manager')) {
    throw new AppError(403, 'FORBIDDEN', 'Only the Owner can create admin accounts');
  }

  if (input.role === 'client' && !input.clientId) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Client accounts must be linked to a clientId');
  }

  if (input.role !== 'client' && input.clientId) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Only client role accounts can have a clientId');
  }

  const temporaryPassword = input.temporaryPassword?.trim() || generateTemporaryPassword(14);
  if (temporaryPassword.length < 8) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Temporary password must be at least 8 characters');
  }

  const username = normalizeIdentifier(input.username);
  const email = input.email ? normalizeIdentifier(input.email) : null;
  const passwordHash = await hashPassword(temporaryPassword);

  try {
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(users)
        .values({
          name: input.name.trim(),
          username,
          email,
          phone: input.phone?.trim() || null,
          role: input.role,
          passwordHash,
          mustChangePassword: true,
          clientId: input.role === 'client' ? input.clientId! : null,
          status: 'active',
          createdBy: ctx.userId,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'user.created',
        entityType: 'user',
        entityId: row.id,
        afterJson: {
          username: row.username,
          role: row.role,
          clientId: row.clientId,
          status: row.status,
        },
      });

      return row;
    });

    return { user: toSafeUser(created), temporaryPassword };
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new AppError(409, 'CONFLICT', 'A user with this User ID or email already exists');
    }
    if (isPgForeignKeyViolation(err)) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Referenced client record does not exist');
    }
    throw err;
  }
}

export async function resetUserPasswordByAdmin(
  db: AppDatabase,
  ctx: AuthContext,
  targetUserId: string,
  customTemporaryPassword?: string,
): Promise<{ user: SafeUser; temporaryPassword: string }> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const rows = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
  const target = rows[0];
  if (!target) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  if (
    ctx.role === 'admin_manager' &&
    (target.role === 'super_admin' || target.role === 'admin_manager')
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Only the Owner can reset admin passwords');
  }

  const temporaryPassword = customTemporaryPassword?.trim() || generateTemporaryPassword(14);
  if (temporaryPassword.length < 8) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Temporary password must be at least 8 characters');
  }
  const passwordHash = await hashPassword(temporaryPassword);

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: true,
        updatedAt: new Date(),
      })
      .where(eq(users.id, target.id))
      .returning();

    await revokeUserSessions(tx, target.id);

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'user.password_reset',
      entityType: 'user',
      entityId: target.id,
      beforeJson: { mustChangePassword: target.mustChangePassword },
      afterJson: { mustChangePassword: true, sessionsRevoked: true },
    });

    return row;
  });

  return { user: toSafeUser(updated), temporaryPassword };
}

export async function updateUserStatusByAdmin(
  db: AppDatabase,
  ctx: AuthContext,
  targetUserId: string,
  nextStatus: UserStatus,
): Promise<SafeUser> {
  requireOwnerApproval(ctx);

  if (targetUserId === ctx.userId && nextStatus === 'suspended') {
    throw new AppError(422, 'VALIDATION_ERROR', 'Owner cannot suspend their own account');
  }

  const rows = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
  const target = rows[0];
  if (!target) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({ status: nextStatus, updatedAt: new Date() })
      .where(eq(users.id, target.id))
      .returning();

    if (nextStatus === 'suspended') {
      await revokeUserSessions(tx, target.id);
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'user.status_updated',
      entityType: 'user',
      entityId: target.id,
      beforeJson: { status: target.status },
      afterJson: { status: nextStatus },
    });

    return row;
  });

  return toSafeUser(updated);
}

export async function listUsersByAdmin(db: AppDatabase, ctx: AuthContext): Promise<SafeUser[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const rows =
    ctx.role === 'super_admin'
      ? await db.select().from(users).orderBy(desc(users.createdAt))
      : await db
          .select()
          .from(users)
          .where(and(ne(users.role, 'super_admin'), ne(users.role, 'admin_manager')))
          .orderBy(desc(users.createdAt));

  return rows.map(toSafeUser);
}

export async function listAuditLogs(
  db: AppDatabase,
  ctx: AuthContext,
  params: { page?: number; pageSize?: number; entityType?: string } = {},
) {
  requireOwnerApproval(ctx);

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const filter = params.entityType ? eq(auditLogs.entityType, params.entityType) : undefined;

  const items = await db
    .select({
      id: auditLogs.id,
      actorUserId: auditLogs.actorUserId,
      actorName: users.name,
      actorUsername: users.username,
      action: auditLogs.action,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      beforeJson: auditLogs.beforeJson,
      afterJson: auditLogs.afterJson,
      metadataJson: auditLogs.metadataJson,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(users, eq(auditLogs.actorUserId, users.id))
    .where(filter)
    .orderBy(desc(auditLogs.createdAt))
    .limit(pageSize)
    .offset(offset);

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(auditLogs)
    .where(filter);

  return {
    items,
    pagination: {
      page,
      pageSize,
      totalItems: total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}
