import { cache } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/db';
import { AppError } from '@/lib/api-error';
import { assertHasRole, assertSessionReady } from './guards';
import { authenticateSessionToken } from './service';
import { SESSION_COOKIE_NAME } from './session';
import type { AuthContext, RequestMetadata, Role } from './types';

export async function getServerAuthContext(): Promise<AuthContext | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawToken) return null;
  return authenticateSessionToken(getDb(), rawToken);
}

const getCachedServerAuthContext = cache(getServerAuthContext);

export async function requireAuth(): Promise<AuthContext> {
  const ctx = await getServerAuthContext();
  if (!ctx) {
    throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
  }
  return ctx;
}

export async function requireReadyAuth(): Promise<AuthContext> {
  const ctx = await requireAuth();
  assertSessionReady(ctx);
  return ctx;
}

/**
 * Ensures portal Server Components have a ready, MFA-verified session; redirects to `/login`
 * instead of throwing AppError so concurrent layout/page SSR never emits uncaught server errors.
 */
export async function requirePortalAuth(): Promise<AuthContext> {
  const ctx = await getCachedServerAuthContext();
  if (!ctx || ctx.mustChangePassword || (ctx.mfaEnabled && !ctx.mfaVerified)) {
    redirect('/login');
  }
  return ctx;
}

export async function requireRole(allowed: readonly Role[]): Promise<AuthContext> {
  const ctx = await requireAuth();
  assertHasRole(ctx, allowed);
  return ctx;
}

export async function setSessionCookie(rawToken: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function extractRequestMeta(): Promise<RequestMetadata> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for');
  const ipAddress = forwarded ? forwarded.split(',')[0].trim() : h.get('x-real-ip');
  return {
    ipAddress: ipAddress ?? null,
    userAgent: h.get('user-agent') ?? null,
  };
}
