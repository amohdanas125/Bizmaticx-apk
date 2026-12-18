import type { DbExecutor } from '@/db';
import { auditLogs } from '@/db/schema';
import type { AuditLogInput } from './types';

/** Appends an immutable audit trail entry inside the caller's database executor/transaction. */
export async function recordAuditLog(executor: DbExecutor, entry: AuditLogInput): Promise<void> {
  await executor.insert(auditLogs).values({
    actorUserId: entry.actorUserId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    beforeJson: entry.beforeJson ?? null,
    afterJson: entry.afterJson ?? null,
    metadataJson: entry.metadataJson ?? null,
  });
}
