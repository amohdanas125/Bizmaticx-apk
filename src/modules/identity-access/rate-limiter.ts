import { eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '@/db';
import { rateLimits } from '@/db/schema';
import { AppError } from '@/lib/api-error';

export async function assertNotRateLimited(
  executor: DbExecutor,
  key: string,
  maxRequests: number,
  now = new Date(),
): Promise<void> {
  const rows = await executor.select().from(rateLimits).where(eq(rateLimits.key, key)).limit(1);
  const record = rows[0];
  if (record && record.expiresAt > now && record.count >= maxRequests) {
    throw new AppError(
      429,
      'RATE_LIMITED',
      'Too many failed login attempts. Please try again after 15 minutes.',
    );
  }
}

/** Atomically increments a PostgreSQL-backed sliding-window counter without TOCTOU races. */
export async function recordRateLimitHit(
  executor: DbExecutor,
  key: string,
  maxRequests: number,
  windowMs: number,
  now = new Date(),
): Promise<{ count: number; limited: boolean }> {
  const nextExpires = new Date(now.getTime() + windowMs);

  const [row] = await executor
    .insert(rateLimits)
    .values({
      key,
      count: 1,
      windowStart: now,
      expiresAt: nextExpires,
    })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.expiresAt} <= ${now} THEN 1 ELSE ${rateLimits.count} + 1 END`,
        windowStart: sql`CASE WHEN ${rateLimits.expiresAt} <= ${now} THEN ${now} ELSE ${rateLimits.windowStart} END`,
        expiresAt: sql`CASE WHEN ${rateLimits.expiresAt} <= ${now} THEN ${nextExpires} ELSE ${rateLimits.expiresAt} END`,
      },
    })
    .returning();

  return {
    count: row.count,
    limited: row.count > maxRequests,
  };
}

export async function clearRateLimit(executor: DbExecutor, key: string): Promise<void> {
  await executor.delete(rateLimits).where(eq(rateLimits.key, key));
}
