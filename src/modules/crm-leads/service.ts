import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  branchClientLinks,
  branchLeadLinks,
  branchUserAssignments,
  clients,
  leadActivities,
  leads,
  userClientAssignments,
  users,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import type { ClientSummary } from '@/modules/clients-packages/types';
import { recordAuditLog } from '@/modules/identity-access/audit';
import { assertHasRole } from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import type { CrmSummaryMetrics } from './contracts';
import type { LeadActivityRecord, LeadActivityType, LeadRecord, LeadStage } from './types';

const OPEN_STAGES = new Set<LeadStage>([
  'new',
  'contacted',
  'meeting',
  'proposal_sent',
  'negotiation',
]);

async function getManagerBranchLeadIds(db: DbExecutor, userId: string): Promise<string[]> {
  const [branchRow] = await db
    .select({ branchId: branchUserAssignments.branchId })
    .from(branchUserAssignments)
    .where(eq(branchUserAssignments.userId, userId))
    .limit(1);
  if (!branchRow) return [];
  const rows = await db
    .select({ leadId: branchLeadLinks.leadId })
    .from(branchLeadLinks)
    .where(eq(branchLeadLinks.branchId, branchRow.branchId));
  return rows.map((r) => r.leadId);
}

async function assertLeadAccess(
  db: DbExecutor,
  ctx: AuthContext,
  row: typeof leads.$inferSelect,
): Promise<void> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  if (ctx.role === 'super_admin') return;
  if (row.assignedToUserId === ctx.userId || row.createdBy === ctx.userId) return;
  const branchLeadIds = await getManagerBranchLeadIds(db, ctx.userId);
  if (branchLeadIds.includes(row.id)) return;
  throw new AppError(403, 'FORBIDDEN', 'You do not have permission to access this lead');
}

async function loadUserNames(
  db: DbExecutor,
  ids: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unique = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (unique.length === 0) return new Map();
  const rows = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(inArray(users.id, unique));
  return new Map(rows.map((r) => [r.id, r.name]));
}

async function hydrateLeads(
  db: DbExecutor,
  rows: (typeof leads.$inferSelect)[],
): Promise<LeadRecord[]> {
  if (rows.length === 0) return [];
  const names = await loadUserNames(
    db,
    rows.map((r) => r.assignedToUserId),
  );
  return rows.map((row) => ({
    ...row,
    assignedToName: row.assignedToUserId ? (names.get(row.assignedToUserId) ?? null) : null,
  }));
}

async function validateLeadAssignee(db: AppDatabase, userId: string): Promise<void> {
  const [target] = await db
    .select({ id: users.id, role: users.role, status: users.status })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (
    !target ||
    target.status !== 'active' ||
    (target.role !== 'super_admin' && target.role !== 'admin_manager')
  ) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Lead owner must be an active Owner or Admin/Manager account',
    );
  }
}

export async function listAssignableLeadOwners(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<{ id: string; name: string; role: string }[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  if (ctx.role !== 'super_admin') {
    return [{ id: ctx.userId, name: ctx.name, role: ctx.role }];
  }
  const rows = await db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(and(eq(users.status, 'active'), inArray(users.role, ['super_admin', 'admin_manager'])));
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listLeads(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { stage?: LeadStage; search?: string; dueOnly?: boolean },
): Promise<LeadRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const conditions = [];
  if (ctx.role !== 'super_admin') {
    const branchLeadIds = await getManagerBranchLeadIds(db, ctx.userId);
    conditions.push(
      branchLeadIds.length > 0
        ? or(
            eq(leads.assignedToUserId, ctx.userId),
            eq(leads.createdBy, ctx.userId),
            inArray(leads.id, branchLeadIds),
          )
        : or(eq(leads.assignedToUserId, ctx.userId), eq(leads.createdBy, ctx.userId)),
    );
  }
  if (filter?.stage) {
    conditions.push(eq(leads.stage, filter.stage));
  }
  if (filter?.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    conditions.push(
      or(ilike(leads.businessName, q), ilike(leads.contactName, q), ilike(leads.phone, q)),
    );
  }

  const rows = await db
    .select()
    .from(leads)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(leads.updatedAt));

  const todayIso = getIstTodayIso();
  const filteredRows = filter?.dueOnly
    ? rows.filter(
        (r) => OPEN_STAGES.has(r.stage) && Boolean(r.followUpDate) && r.followUpDate! <= todayIso,
      )
    : rows;

  return hydrateLeads(db, filteredRows);
}

export async function createLead(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    businessName: string;
    contactName: string;
    phone: string;
    email?: string | null;
    source?: string;
    stage?: LeadStage;
    followUpDate?: string | null;
    estimatedValuePaise?: number;
    notes?: string | null;
    assignedToUserId?: string | null;
  },
): Promise<LeadRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  let assigneeId = input.assignedToUserId ?? null;
  if (ctx.role === 'admin_manager') {
    if (assigneeId && assigneeId !== ctx.userId) {
      throw new AppError(403, 'FORBIDDEN', 'Managers cannot assign leads to other users');
    }
    assigneeId = ctx.userId;
  } else if (assigneeId) {
    await validateLeadAssignee(db, assigneeId);
  }

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(leads)
      .values({
        businessName: input.businessName.trim(),
        contactName: input.contactName.trim(),
        phone: input.phone.trim(),
        email: input.email ? input.email.trim().toLowerCase() : null,
        source: input.source?.trim() || 'Manual',
        stage: input.stage ?? 'new',
        followUpDate: input.followUpDate ?? null,
        estimatedValuePaise: input.estimatedValuePaise ?? 0,
        notes: input.notes?.trim() || null,
        assignedToUserId: assigneeId,
        createdBy: ctx.userId,
      })
      .returning();

    await tx.insert(leadActivities).values({
      leadId: row.id,
      authorUserId: ctx.userId,
      activityType: 'note',
      body: `Lead created from ${row.source}${row.notes ? `: ${row.notes}` : '.'}`,
    });

    if (ctx.role === 'admin_manager') {
      const [mgrBranch] = await tx
        .select({ branchId: branchUserAssignments.branchId })
        .from(branchUserAssignments)
        .where(eq(branchUserAssignments.userId, ctx.userId))
        .limit(1);
      if (mgrBranch) {
        await tx
          .insert(branchLeadLinks)
          .values({
            branchId: mgrBranch.branchId,
            leadId: row.id,
            assignedBy: ctx.userId,
          })
          .onConflictDoNothing();
      }
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'lead.created',
      entityType: 'lead',
      entityId: row.id,
      afterJson: {
        businessName: row.businessName,
        stage: row.stage,
        source: row.source,
        assignedToUserId: row.assignedToUserId,
      },
    });

    return row;
  });

  const [hydrated] = await hydrateLeads(db, [inserted]);
  return hydrated;
}

export async function updateLead(
  db: AppDatabase,
  ctx: AuthContext,
  leadId: string,
  patch: {
    businessName?: string;
    contactName?: string;
    phone?: string;
    email?: string | null;
    source?: string;
    stage?: LeadStage;
    followUpDate?: string | null;
    estimatedValuePaise?: number;
    notes?: string | null;
    lostReason?: string | null;
    assignedToUserId?: string | null;
  },
): Promise<LeadRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Lead not found');
  }
  await assertLeadAccess(db, ctx, existing);

  if (
    ctx.role !== 'super_admin' &&
    patch.assignedToUserId !== undefined &&
    patch.assignedToUserId !== existing.assignedToUserId
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Only the Owner can reassign leads');
  }
  if (patch.assignedToUserId) {
    await validateLeadAssignee(db, patch.assignedToUserId);
  }
  if (existing.convertedClientId && patch.stage && patch.stage !== 'won') {
    throw new AppError(409, 'CONFLICT', 'Converted lead stage cannot be changed from Won');
  }

  const nextStage = patch.stage ?? existing.stage;
  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(leads)
      .set({
        businessName:
          patch.businessName !== undefined ? patch.businessName.trim() : existing.businessName,
        contactName:
          patch.contactName !== undefined ? patch.contactName.trim() : existing.contactName,
        phone: patch.phone !== undefined ? patch.phone.trim() : existing.phone,
        email: patch.email !== undefined ? patch.email : existing.email,
        source: patch.source !== undefined ? patch.source.trim() : existing.source,
        stage: nextStage,
        followUpDate:
          patch.followUpDate !== undefined ? patch.followUpDate : existing.followUpDate,
        estimatedValuePaise:
          patch.estimatedValuePaise !== undefined
            ? patch.estimatedValuePaise
            : existing.estimatedValuePaise,
        notes: patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes,
        lostReason:
          patch.lostReason !== undefined ? patch.lostReason?.trim() || null : existing.lostReason,
        assignedToUserId:
          patch.assignedToUserId !== undefined ? patch.assignedToUserId : existing.assignedToUserId,
        updatedAt: new Date(),
      })
      .where(eq(leads.id, leadId))
      .returning();

    if (patch.stage && patch.stage !== existing.stage) {
      await tx.insert(leadActivities).values({
        leadId: row.id,
        authorUserId: ctx.userId,
        activityType: 'stage_change',
        body: `Stage moved from ${existing.stage} to ${row.stage}${
          row.stage === 'lost' && row.lostReason ? ` (${row.lostReason})` : ''
        }.`,
      });
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'lead.updated',
      entityType: 'lead',
      entityId: row.id,
      beforeJson: { stage: existing.stage, assignedToUserId: existing.assignedToUserId },
      afterJson: { stage: row.stage, assignedToUserId: row.assignedToUserId },
    });

    return row;
  });

  const [hydrated] = await hydrateLeads(db, [updated]);
  return hydrated;
}

export async function listLeadActivities(
  db: AppDatabase,
  ctx: AuthContext,
  leadId: string,
): Promise<LeadActivityRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [leadRow] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!leadRow) {
    throw new AppError(404, 'NOT_FOUND', 'Lead not found');
  }
  await assertLeadAccess(db, ctx, leadRow);

  const rows = await db
    .select()
    .from(leadActivities)
    .where(eq(leadActivities.leadId, leadId))
    .orderBy(leadActivities.createdAt);

  const names = await loadUserNames(
    db,
    rows.map((r) => r.authorUserId),
  );

  return rows.map((r) => ({
    ...r,
    authorName: names.get(r.authorUserId) ?? 'Staff',
  }));
}

export async function addLeadActivity(
  db: AppDatabase,
  ctx: AuthContext,
  leadId: string,
  input: { activityType?: LeadActivityType; body: string },
): Promise<LeadActivityRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [leadRow] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!leadRow) {
    throw new AppError(404, 'NOT_FOUND', 'Lead not found');
  }
  await assertLeadAccess(db, ctx, leadRow);

  const activityType = input.activityType ?? 'note';
  if (activityType === 'converted') {
    throw new AppError(422, 'VALIDATION_ERROR', 'Use the lead conversion action to mark converted');
  }

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(leadActivities)
      .values({
        leadId,
        authorUserId: ctx.userId,
        activityType,
        body: input.body.trim(),
      })
      .returning();

    await tx.update(leads).set({ updatedAt: new Date() }).where(eq(leads.id, leadId));
    return row;
  });

  return {
    ...inserted,
    authorName: ctx.name,
  };
}

export async function convertLeadToClient(
  db: AppDatabase,
  ctx: AuthContext,
  leadId: string,
  input: { clientStatus?: 'prospect' | 'active'; billingAddress?: string | null } = {},
): Promise<{ lead: LeadRecord; client: ClientSummary }> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db.select().from(leads).where(eq(leads.id, leadId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Lead not found');
  }
  await assertLeadAccess(db, ctx, existing);

  if (existing.convertedClientId) {
    throw new AppError(409, 'CONFLICT', 'Lead has already been converted to a client');
  }
  if (existing.stage === 'lost') {
    throw new AppError(422, 'VALIDATION_ERROR', 'Move a Lost lead back to an active/Won stage before converting');
  }

  const now = new Date();
  const res = await db.transaction(async (tx) => {
    const [clientRow] = await tx
      .insert(clients)
      .values({
        businessName: existing.businessName,
        contactName: existing.contactName,
        phone: existing.phone,
        email: existing.email,
        billingAddress: input.billingAddress?.trim() || null,
        status: input.clientStatus ?? 'active',
        ownerUserId: existing.assignedToUserId ?? ctx.userId,
        notes: existing.notes,
        createdBy: ctx.userId,
      })
      .returning();

    const candidateUserIds = Array.from(
      new Set([existing.assignedToUserId, ctx.userId].filter((id): id is string => Boolean(id))),
    );
    if (candidateUserIds.length > 0) {
      const staffRows = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(inArray(users.id, candidateUserIds));

      for (const staff of staffRows) {
        if (staff.role === 'admin_manager') {
          await tx
            .insert(userClientAssignments)
            .values({
              userId: staff.id,
              clientId: clientRow.id,
              assignedBy: ctx.userId,
            })
            .onConflictDoNothing();
        }
      }
    }

    const [leadBranch] = await tx
      .select({ branchId: branchLeadLinks.branchId })
      .from(branchLeadLinks)
      .where(eq(branchLeadLinks.leadId, leadId))
      .limit(1);
    if (leadBranch) {
      await tx
        .insert(branchClientLinks)
        .values({
          branchId: leadBranch.branchId,
          clientId: clientRow.id,
          assignedBy: ctx.userId,
        })
        .onConflictDoNothing();
    }

    const [updatedLead] = await tx
      .update(leads)
      .set({
        stage: 'won',
        convertedClientId: clientRow.id,
        convertedAt: now,
        updatedAt: now,
      })
      .where(eq(leads.id, leadId))
      .returning();

    await tx.insert(leadActivities).values({
      leadId,
      authorUserId: ctx.userId,
      activityType: 'converted',
      body: `Lead won and converted to client profile (${clientRow.businessName}).`,
    });

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'client.created',
      entityType: 'client',
      entityId: clientRow.id,
      afterJson: { businessName: clientRow.businessName, fromLeadId: leadId },
    });

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'lead.converted',
      entityType: 'lead',
      entityId: leadId,
      beforeJson: { stage: existing.stage },
      afterJson: { stage: 'won', convertedClientId: clientRow.id },
    });

    return { clientRow, updatedLead };
  });

  const [hydratedLead] = await hydrateLeads(db, [res.updatedLead]);
  return {
    lead: hydratedLead,
    client: res.clientRow,
  };
}

export async function getCrmSummary(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<CrmSummaryMetrics> {
  const all = await listLeads(db, ctx);
  const todayIso = getIstTodayIso();

  let totalOpenLeads = 0;
  let newLeadsCount = 0;
  let followUpsDueCount = 0;
  let wonLeadsCount = 0;

  for (const lead of all) {
    if (OPEN_STAGES.has(lead.stage)) {
      totalOpenLeads++;
      if (lead.stage === 'new') newLeadsCount++;
      if (lead.followUpDate && lead.followUpDate <= todayIso) followUpsDueCount++;
    } else if (lead.stage === 'won') {
      wonLeadsCount++;
    }
  }

  return {
    totalOpenLeads,
    newLeadsCount,
    followUpsDueCount,
    wonLeadsCount,
  };
}
