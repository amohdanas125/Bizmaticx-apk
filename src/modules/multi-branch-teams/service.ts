import { and, desc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  branchClientLinks,
  branches,
  branchLeadLinks,
  branchUserAssignments,
  clients,
  invoices,
  leads,
  payments,
  teams,
  users,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { recordAuditLog } from '@/modules/identity-access/audit';
import { assertHasRole, requireOwnerApproval } from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import type {
  BranchOverviewRow,
  BranchRecord,
  BranchUserLinkView,
  TeamDepartment,
  TeamRecord,
} from './types';

function getPgErrorCode(err: unknown): string | null {
  if (!err || typeof err !== 'object') return null;
  if ('code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  if ('cause' in err) {
    return getPgErrorCode((err as { cause?: unknown }).cause);
  }
  return null;
}

export async function getUserBranchId(db: DbExecutor, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ branchId: branchUserAssignments.branchId })
    .from(branchUserAssignments)
    .where(eq(branchUserAssignments.userId, userId))
    .limit(1);
  return row?.branchId ?? null;
}

export async function listBranches(db: AppDatabase, ctx: AuthContext): Promise<BranchRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  if (ctx.role === 'super_admin') {
    return db
      .select()
      .from(branches)
      .orderBy(desc(branches.isHeadquarters), branches.name);
  }

  const assignedBranchId = await getUserBranchId(db, ctx.userId);
  if (!assignedBranchId) return [];
  return db.select().from(branches).where(eq(branches.id, assignedBranchId));
}

export async function createBranch(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    name: string;
    code: string;
    city: string;
    address?: string | null;
    gstin?: string | null;
    isHeadquarters?: boolean;
  },
): Promise<BranchRecord> {
  requireOwnerApproval(ctx);

  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(branches)
        .values({
          name: input.name.trim(),
          code: input.code.trim().toUpperCase(),
          city: input.city.trim(),
          address: input.address?.trim() || null,
          gstin: input.gstin?.trim() || null,
          isHeadquarters: Boolean(input.isHeadquarters),
          createdBy: ctx.userId,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'branch.created',
        entityType: 'branch',
        entityId: row.id,
        afterJson: { name: row.name, code: row.code, city: row.city },
      });

      return row;
    });
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new AppError(409, 'CONFLICT', 'A branch with this name or code already exists');
    }
    throw err;
  }
}

export async function updateBranch(
  db: AppDatabase,
  ctx: AuthContext,
  branchId: string,
  patch: {
    name?: string;
    city?: string;
    address?: string | null;
    gstin?: string | null;
    isHeadquarters?: boolean;
    isActive?: boolean;
  },
): Promise<BranchRecord> {
  requireOwnerApproval(ctx);

  const [existing] = await db.select().from(branches).where(eq(branches.id, branchId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Branch not found');
  }

  try {
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(branches)
        .set({
          name: patch.name !== undefined ? patch.name.trim() : existing.name,
          city: patch.city !== undefined ? patch.city.trim() : existing.city,
          address: patch.address !== undefined ? patch.address?.trim() || null : existing.address,
          gstin: patch.gstin !== undefined ? patch.gstin?.trim() || null : existing.gstin,
          isHeadquarters:
            patch.isHeadquarters !== undefined ? patch.isHeadquarters : existing.isHeadquarters,
          isActive: patch.isActive !== undefined ? patch.isActive : existing.isActive,
          updatedAt: new Date(),
        })
        .where(eq(branches.id, branchId))
        .returning();

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'branch.updated',
        entityType: 'branch',
        entityId: branchId,
        afterJson: { name: updated.name, isActive: updated.isActive },
      });
      return updated;
    });
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new AppError(409, 'CONFLICT', 'A branch with this name already exists');
    }
    throw err;
  }
}

export async function listTeams(
  db: AppDatabase,
  ctx: AuthContext,
  branchId?: string,
): Promise<TeamRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  let effectiveBranchId = branchId;
  if (ctx.role !== 'super_admin') {
    const myBranchId = await getUserBranchId(db, ctx.userId);
    if (!myBranchId) return [];
    if (effectiveBranchId && effectiveBranchId !== myBranchId) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot access teams from another branch');
    }
    effectiveBranchId = myBranchId;
  }

  const rows = await db
    .select({
      team: teams,
      branchName: branches.name,
    })
    .from(teams)
    .innerJoin(branches, eq(teams.branchId, branches.id))
    .where(effectiveBranchId ? eq(teams.branchId, effectiveBranchId) : undefined)
    .orderBy(branches.name, teams.name);

  const leadIds = Array.from(
    new Set(rows.map((r) => r.team.leadUserId).filter((id): id is string => Boolean(id))),
  );
  const leadRows =
    leadIds.length > 0
      ? await db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, leadIds))
      : [];
  const leadMap = new Map(leadRows.map((u) => [u.id, u.name]));

  return rows.map((r) => ({
    ...r.team,
    branchName: r.branchName,
    leadUserName: r.team.leadUserId ? (leadMap.get(r.team.leadUserId) ?? null) : null,
  }));
}

export async function createTeam(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    branchId: string;
    name: string;
    department: TeamDepartment;
    leadUserId?: string | null;
  },
): Promise<TeamRecord> {
  requireOwnerApproval(ctx);

  const [branchRow] = await db
    .select()
    .from(branches)
    .where(eq(branches.id, input.branchId))
    .limit(1);
  if (!branchRow) {
    throw new AppError(404, 'NOT_FOUND', 'Branch not found');
  }

  let leadUserName: string | null = null;
  if (input.leadUserId) {
    const [leadUser] = await db
      .select({ id: users.id, name: users.name, role: users.role, status: users.status })
      .from(users)
      .where(eq(users.id, input.leadUserId))
      .limit(1);
    if (!leadUser || leadUser.role === 'client' || leadUser.status !== 'active') {
      throw new AppError(422, 'VALIDATION_ERROR', 'Team lead must be an active agency staff user');
    }
    leadUserName = leadUser.name;
  }

  try {
    const inserted = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(teams)
        .values({
          branchId: input.branchId,
          name: input.name.trim(),
          department: input.department,
          leadUserId: input.leadUserId ?? null,
          createdBy: ctx.userId,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'team.created',
        entityType: 'team',
        entityId: row.id,
        afterJson: { branchId: row.branchId, name: row.name, department: row.department },
      });
      return row;
    });

    return {
      ...inserted,
      branchName: branchRow.name,
      leadUserName,
    };
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new AppError(409, 'CONFLICT', 'A team with this name already exists in this branch');
    }
    throw err;
  }
}

export async function updateTeam(
  db: AppDatabase,
  ctx: AuthContext,
  teamId: string,
  patch: {
    name?: string;
    department?: TeamDepartment;
    leadUserId?: string | null;
    isActive?: boolean;
  },
): Promise<TeamRecord> {
  requireOwnerApproval(ctx);

  const [existing] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Team not found');
  }

  if (patch.leadUserId) {
    const [leadUser] = await db
      .select({ id: users.id, role: users.role, status: users.status })
      .from(users)
      .where(eq(users.id, patch.leadUserId))
      .limit(1);
    if (!leadUser || leadUser.role === 'client' || leadUser.status !== 'active') {
      throw new AppError(422, 'VALIDATION_ERROR', 'Team lead must be an active agency staff user');
    }
  }

  await db
    .update(teams)
    .set({
      name: patch.name !== undefined ? patch.name.trim() : existing.name,
      department: patch.department ?? existing.department,
      leadUserId: patch.leadUserId !== undefined ? patch.leadUserId : existing.leadUserId,
      isActive: patch.isActive !== undefined ? patch.isActive : existing.isActive,
      updatedAt: new Date(),
    })
    .where(eq(teams.id, teamId));

  const list = await listTeams(db, ctx, existing.branchId);
  return list.find((t) => t.id === teamId)!;
}

export async function assignEntityToBranch(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    entityType: 'user' | 'client' | 'lead';
    branchId: string;
    targetId: string;
    teamId?: string | null;
  },
): Promise<{ ok: true }> {
  requireOwnerApproval(ctx);

  const [branchRow] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.id, input.branchId))
    .limit(1);
  if (!branchRow) {
    throw new AppError(404, 'NOT_FOUND', 'Branch not found');
  }

  if (input.entityType === 'user') {
    const [uRow] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, input.targetId))
      .limit(1);
    if (!uRow || uRow.role === 'client') {
      throw new AppError(422, 'VALIDATION_ERROR', 'Only agency staff accounts can join a branch');
    }

    if (input.teamId) {
      const [tRow] = await db
        .select({ id: teams.id, branchId: teams.branchId })
        .from(teams)
        .where(eq(teams.id, input.teamId))
        .limit(1);
      if (!tRow || tRow.branchId !== input.branchId) {
        throw new AppError(422, 'VALIDATION_ERROR', 'Selected team does not belong to this branch');
      }
    }

    await db.transaction(async (tx) => {
      await tx
        .insert(branchUserAssignments)
        .values({
          branchId: input.branchId,
          teamId: input.teamId ?? null,
          userId: input.targetId,
          assignedBy: ctx.userId,
        })
        .onConflictDoUpdate({
          target: branchUserAssignments.userId,
          set: {
            branchId: input.branchId,
            teamId: input.teamId ?? null,
            assignedBy: ctx.userId,
          },
        });

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'branch.user_assigned',
        entityType: 'branch',
        entityId: input.branchId,
        afterJson: { userId: input.targetId, teamId: input.teamId ?? null },
      });
    });
    return { ok: true };
  }

  if (input.entityType === 'client') {
    const [cRow] = await db
      .select({ id: clients.id })
      .from(clients)
      .where(eq(clients.id, input.targetId))
      .limit(1);
    if (!cRow) {
      throw new AppError(404, 'NOT_FOUND', 'Client not found');
    }

    await db.transaction(async (tx) => {
      await tx
        .insert(branchClientLinks)
        .values({
          branchId: input.branchId,
          clientId: input.targetId,
          assignedBy: ctx.userId,
        })
        .onConflictDoUpdate({
          target: branchClientLinks.clientId,
          set: { branchId: input.branchId, assignedBy: ctx.userId },
        });

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'branch.client_assigned',
        entityType: 'branch',
        entityId: input.branchId,
        afterJson: { clientId: input.targetId },
      });
    });
    return { ok: true };
  }

  const [lRow] = await db
    .select({ id: leads.id })
    .from(leads)
    .where(eq(leads.id, input.targetId))
    .limit(1);
  if (!lRow) {
    throw new AppError(404, 'NOT_FOUND', 'Lead not found');
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(branchLeadLinks)
      .values({
        branchId: input.branchId,
        leadId: input.targetId,
        assignedBy: ctx.userId,
      })
      .onConflictDoUpdate({
        target: branchLeadLinks.leadId,
        set: { branchId: input.branchId, assignedBy: ctx.userId },
      });

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'branch.lead_assigned',
      entityType: 'branch',
      entityId: input.branchId,
      afterJson: { leadId: input.targetId },
    });
  });

  return { ok: true };
}

export async function listBranchUserMemberships(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<BranchUserLinkView[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  let scopedBranchId: string | null = null;
  if (ctx.role !== 'super_admin') {
    scopedBranchId = await getUserBranchId(db, ctx.userId);
    if (!scopedBranchId) return [];
  }

  const rows = await db
    .select({
      assignment: branchUserAssignments,
      branchName: branches.name,
      userName: users.name,
      userRole: users.role,
    })
    .from(branchUserAssignments)
    .innerJoin(branches, eq(branchUserAssignments.branchId, branches.id))
    .innerJoin(users, eq(branchUserAssignments.userId, users.id))
    .where(scopedBranchId ? eq(branchUserAssignments.branchId, scopedBranchId) : undefined);

  const teamIds = Array.from(
    new Set(rows.map((r) => r.assignment.teamId).filter((id): id is string => Boolean(id))),
  );
  const teamRows =
    teamIds.length > 0
      ? await db.select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, teamIds))
      : [];
  const teamMap = new Map(teamRows.map((t) => [t.id, t.name]));

  return rows.map((r) => ({
    id: r.assignment.id,
    branchId: r.assignment.branchId,
    branchName: r.branchName,
    teamId: r.assignment.teamId,
    teamName: r.assignment.teamId ? (teamMap.get(r.assignment.teamId) ?? null) : null,
    userId: r.assignment.userId,
    userName: r.userName,
    userRole: r.userRole,
  }));
}

export async function getBranchOverviewMetrics(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<BranchOverviewRow[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const branchList = await listBranches(db, ctx);
  if (branchList.length === 0) return [];

  const branchIds = branchList.map((b) => b.id);
  const [userLinks, teamRows, clientLinks, leadLinks] = await Promise.all([
    db
      .select()
      .from(branchUserAssignments)
      .where(inArray(branchUserAssignments.branchId, branchIds)),
    db.select().from(teams).where(inArray(teams.branchId, branchIds)),
    db.select().from(branchClientLinks).where(inArray(branchClientLinks.branchId, branchIds)),
    db.select().from(branchLeadLinks).where(inArray(branchLeadLinks.branchId, branchIds)),
  ]);

  const allClientIds = Array.from(new Set(clientLinks.map((c) => c.clientId)));
  const [invRows, payRows] =
    allClientIds.length > 0
      ? await Promise.all([
          db
            .select({ clientId: invoices.clientId, totalPaise: invoices.totalPaise, status: invoices.status })
            .from(invoices)
            .where(inArray(invoices.clientId, allClientIds)),
          db
            .select({ clientId: payments.clientId, amountPaise: payments.amountPaise, status: payments.status })
            .from(payments)
            .where(and(inArray(payments.clientId, allClientIds), eq(payments.status, 'recorded'))),
        ])
      : [[], []];

  return branchList.map((b) => {
    const bClientIds = new Set(clientLinks.filter((c) => c.branchId === b.id).map((c) => c.clientId));
    const billedPaise = invRows
      .filter((i) => bClientIds.has(i.clientId) && ['issued', 'partially_paid', 'paid'].includes(i.status))
      .reduce((s, i) => s + i.totalPaise, 0);
    const collectedPaise = payRows
      .filter((p) => bClientIds.has(p.clientId))
      .reduce((s, p) => s + p.amountPaise, 0);

    return {
      branchId: b.id,
      name: b.name,
      code: b.code,
      city: b.city,
      isHeadquarters: b.isHeadquarters,
      isActive: b.isActive,
      staffCount: userLinks.filter((u) => u.branchId === b.id).length,
      teamCount: teamRows.filter((t) => t.branchId === b.id).length,
      clientsCount: bClientIds.size,
      leadsCount: leadLinks.filter((l) => l.branchId === b.id).length,
      billedPaise,
      collectedPaise,
    };
  });
}
