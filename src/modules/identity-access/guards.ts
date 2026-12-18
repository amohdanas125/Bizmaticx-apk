import { AppError } from '@/lib/api-error';
import type { AuthContext, Role } from './types';

/** Ensures the authenticated session has completed mandatory password reset and MFA checks. */
export function assertSessionReady(ctx: AuthContext): void {
  if (ctx.mustChangePassword) {
    throw new AppError(
      403,
      'PASSWORD_CHANGE_REQUIRED',
      'Please change your temporary password before accessing the portal',
    );
  }
  if (ctx.mfaEnabled && !ctx.mfaVerified) {
    throw new AppError(
      403,
      'MFA_REQUIRED',
      'Multi-factor authentication verification is required for this session',
    );
  }
}

export function assertHasRole(ctx: AuthContext, allowed: readonly Role[]): void {
  assertSessionReady(ctx);
  if (!allowed.includes(ctx.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action');
  }
}

/** Enforces Owner-only approvals for discounts, refunds, expenses, and package edits. */
export function requireOwnerApproval(ctx: AuthContext): void {
  assertSessionReady(ctx);
  if (ctx.role !== 'super_admin') {
    throw new AppError(403, 'FORBIDDEN', 'Only the Owner can approve this action');
  }
}

/** Enforces client-level row ownership across all roles. */
export function assertClientAccess(
  ctx: AuthContext,
  targetClientId: string,
  assignedClientIds: readonly string[] = [],
): void {
  assertSessionReady(ctx);

  if (ctx.role === 'super_admin') {
    return;
  }

  if (ctx.role === 'client') {
    if (!ctx.clientId || ctx.clientId !== targetClientId) {
      throw new AppError(403, 'FORBIDDEN', 'Access denied for this client resource');
    }
    return;
  }

  if (!assignedClientIds.includes(targetClientId)) {
    throw new AppError(403, 'FORBIDDEN', 'This client is not assigned to your account');
  }
}
