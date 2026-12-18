import { and, eq, isNull } from 'drizzle-orm';
import type { DbExecutor } from '@/db';
import { sessions } from '@/db/schema';
import { generateSessionToken, hashToken } from './crypto';

export const SESSION_COOKIE_NAME = 'bizmaticx_session';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function createSession(
  executor: DbExecutor,
  params: {
    userId: string;
    mfaVerified: boolean;
    ipAddress?: string | null;
    userAgent?: string | null;
    now?: Date;
  },
): Promise<{ sessionId: string; rawToken: string; expiresAt: Date }> {
  const now = params.now ?? new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
  const rawToken = generateSessionToken();
  const tokenHash = hashToken(rawToken);

  const [row] = await executor
    .insert(sessions)
    .values({
      userId: params.userId,
      tokenHash,
      mfaVerified: params.mfaVerified,
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null,
      expiresAt,
    })
    .returning();

  return { sessionId: row.id, rawToken, expiresAt };
}

export async function revokeUserSessions(
  executor: DbExecutor,
  userId: string,
  now = new Date(),
): Promise<void> {
  await executor
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}

export async function revokeSessionById(
  executor: DbExecutor,
  sessionId: string,
  now = new Date(),
): Promise<void> {
  await executor
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}
