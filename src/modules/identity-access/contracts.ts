import type { AuthContext, AuditLogInput, Role } from './types';
import type { DbExecutor } from '@/db';

export type { AuthContext, AuditLogInput, Role, SafeUser, UserStatus } from './types';

/** Public contract exposed by Module 1 (identity-access) to downstream modules. */
export interface IdentityBoundary {
  requireAuth(): Promise<AuthContext>;
  requireRole(allowed: readonly Role[]): Promise<AuthContext>;
  requireOwnerApproval(ctx: AuthContext): void;
  assertClientAccess(
    ctx: AuthContext,
    targetClientId: string,
    assignedClientIds?: readonly string[],
  ): void;
  recordAuditLog(executor: DbExecutor, entry: AuditLogInput): Promise<void>;
}
