import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  branchClientLinks,
  branchUserAssignments,
  clientContracts,
  clients,
  contractRequests,
  deliverables,
  packages,
  userClientAssignments,
  users,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  assertClientAccess,
  assertHasRole,
  requireOwnerApproval,
} from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import {
  addDaysIso,
  computeContractDisplayStatus,
  computeDefaultEndDateIso,
  computeNetPricePaise,
} from './lifecycle';
import type {
  ClientReminderMode,
  ClientStatus,
  ClientSummary,
  ContractApprovalStatus,
  ContractRequestStatus,
  ContractRequestType,
  ContractWithDeliverables,
  DeliverableRecord,
  PackageDeliverableTemplate,
  PendingContractPatch,
} from './types';

export async function listAssignedClientIds(db: DbExecutor, userId: string): Promise<string[]> {
  const [explicitRows, staffInfo] = await Promise.all([
    db
      .select({ clientId: userClientAssignments.clientId })
      .from(userClientAssignments)
      .where(eq(userClientAssignments.userId, userId)),
    db
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1),
  ]);

  const ids = explicitRows.map((r) => r.clientId);
  if (staffInfo[0]?.role === 'admin_manager') {
    const [branchRow] = await db
      .select({ branchId: branchUserAssignments.branchId })
      .from(branchUserAssignments)
      .where(eq(branchUserAssignments.userId, userId))
      .limit(1);
    if (branchRow) {
      const branchClients = await db
        .select({ clientId: branchClientLinks.clientId })
        .from(branchClientLinks)
        .where(eq(branchClientLinks.branchId, branchRow.branchId));
      for (const bc of branchClients) {
        ids.push(bc.clientId);
      }
    }
  }

  return Array.from(new Set(ids));
}

async function assertScopedClientAccess(
  db: DbExecutor,
  ctx: AuthContext,
  targetClientId: string,
): Promise<void> {
  if (ctx.role === 'super_admin' || ctx.role === 'client') {
    assertClientAccess(ctx, targetClientId);
    return;
  }
  const assignedIds = await listAssignedClientIds(db, ctx.userId);
  assertClientAccess(ctx, targetClientId, assignedIds);
}

function toClientSummary(row: typeof clients.$inferSelect): ClientSummary {
  return {
    id: row.id,
    businessName: row.businessName,
    contactName: row.contactName,
    phone: row.phone,
    email: row.email,
    billingAddress: row.billingAddress,
    gstin: row.gstin,
    status: row.status,
    ownerUserId: row.ownerUserId,
    notes: row.notes,
    autoRemindersEnabled: row.autoRemindersEnabled,
    reminderMode: (row.reminderMode as ClientReminderMode) || 'auto_send',
    remindersPausedUntil: row.remindersPausedUntil ?? null,
    remindersPauseReason: row.remindersPauseReason ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toDeliverableRecord(row: typeof deliverables.$inferSelect): DeliverableRecord {
  return {
    id: row.id,
    contractId: row.contractId,
    clientId: row.clientId,
    serviceName: row.serviceName,
    quantity: row.quantity,
    period: row.period,
    usageCount: row.usageCount,
    remainingCount: row.quantity === null ? null : Math.max(0, row.quantity - row.usageCount),
  };
}

async function hydrateContracts(
  db: DbExecutor,
  contractRows: (typeof clientContracts.$inferSelect)[],
): Promise<ContractWithDeliverables[]> {
  if (contractRows.length === 0) return [];
  const ids = contractRows.map((c) => c.id);
  const deliverableRows = await db
    .select()
    .from(deliverables)
    .where(inArray(deliverables.contractId, ids));

  const byContract = new Map<string, DeliverableRecord[]>();
  for (const row of deliverableRows) {
    const existing = byContract.get(row.contractId) ?? [];
    existing.push(toDeliverableRecord(row));
    byContract.set(row.contractId, existing);
  }

  return contractRows.map((c) => ({
    id: c.id,
    clientId: c.clientId,
    packageId: c.packageId,
    packageVersion: c.packageVersion,
    packageName: c.packageName,
    agreedPricePaise: c.agreedPricePaise,
    discountPaise: c.discountPaise,
    netPricePaise: c.netPricePaise,
    adManagementFeePaise: c.adManagementFeePaise,
    includedAdBudgetPaise: c.includedAdBudgetPaise,
    durationDays: c.durationDays,
    startDate: c.startDate,
    endDate: c.endDate,
    renewalDate: c.renewalDate,
    platforms: c.platformsJson,
    exclusions: c.exclusions,
    paymentSchedule: c.paymentSchedule,
    agreementFileKey: c.agreementFileKey,
    version: c.version,
    lifecycleStatus: c.lifecycleStatus,
    approvalStatus: c.approvalStatus,
    displayStatus: computeContractDisplayStatus({
      approvalStatus: c.approvalStatus,
      lifecycleStatus: c.lifecycleStatus,
      endDate: c.endDate,
    }),
    pendingPatch: c.pendingPatchJson,
    statusReason: c.statusReason,
    approvedBy: c.approvedBy,
    approvedAt: c.approvedAt,
    createdBy: c.createdBy,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    deliverables: byContract.get(c.id) ?? [],
  }));
}

export async function listClients(
  db: AppDatabase,
  ctx: AuthContext,
  params: { page?: number; pageSize?: number; status?: ClientStatus; search?: string } = {},
) {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee']);

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
  const offset = (page - 1) * pageSize;

  const conditions = [];
  if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) {
      return {
        items: [] as ClientSummary[],
        pagination: { page, pageSize, totalItems: 0, totalPages: 1 },
      };
    }
    conditions.push(inArray(clients.id, assigned));
  }

  if (params.status) {
    conditions.push(eq(clients.status, params.status));
  }
  if (params.search?.trim()) {
    const pattern = `%${params.search.trim()}%`;
    conditions.push(or(ilike(clients.businessName, pattern), ilike(clients.contactName, pattern)));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const rows = await db
    .select()
    .from(clients)
    .where(whereClause)
    .orderBy(desc(clients.createdAt))
    .limit(pageSize)
    .offset(offset);

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(clients)
    .where(whereClause);

  return {
    items: rows.map(toClientSummary),
    pagination: {
      page,
      pageSize,
      totalItems: total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export async function createClient(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    businessName: string;
    contactName: string;
    phone: string;
    email?: string | null;
    billingAddress?: string | null;
    gstin?: string | null;
    status?: ClientStatus;
    ownerUserId?: string | null;
    notes?: string | null;
  },
): Promise<ClientSummary> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const created = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(clients)
      .values({
        businessName: input.businessName.trim(),
        contactName: input.contactName.trim(),
        phone: input.phone.trim(),
        email: input.email ? input.email.trim().toLowerCase() : null,
        billingAddress: input.billingAddress?.trim() || null,
        gstin: input.gstin?.trim() || null,
        status: input.status ?? 'active',
        ownerUserId: input.ownerUserId || null,
        notes: input.notes?.trim() || null,
        createdBy: ctx.userId,
      })
      .returning();

    if (ctx.role === 'admin_manager') {
      await tx
        .insert(userClientAssignments)
        .values({
          userId: ctx.userId,
          clientId: row.id,
          assignedBy: ctx.userId,
        })
        .onConflictDoNothing();

      const [mgrBranch] = await tx
        .select({ branchId: branchUserAssignments.branchId })
        .from(branchUserAssignments)
        .where(eq(branchUserAssignments.userId, ctx.userId))
        .limit(1);
      if (mgrBranch) {
        await tx
          .insert(branchClientLinks)
          .values({
            branchId: mgrBranch.branchId,
            clientId: row.id,
            assignedBy: ctx.userId,
          })
          .onConflictDoNothing();
      }
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'client.created',
      entityType: 'client',
      entityId: row.id,
      afterJson: {
        businessName: row.businessName,
        status: row.status,
      },
    });

    return row;
  });

  return toClientSummary(created);
}

export async function getClientById(
  db: AppDatabase,
  ctx: AuthContext,
  clientId: string,
): Promise<ClientSummary> {
  await assertScopedClientAccess(db, ctx, clientId);
  const rows = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
  if (!rows[0]) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }
  return toClientSummary(rows[0]);
}

export async function getClientDetail(db: AppDatabase, ctx: AuthContext, clientId: string) {
  const client = await getClientById(db, ctx, clientId);

  const [contractRows, assignedStaff, clientLogins] = await Promise.all([
    db
      .select()
      .from(clientContracts)
      .where(eq(clientContracts.clientId, clientId))
      .orderBy(desc(clientContracts.createdAt)),
    db
      .select({
        userId: users.id,
        name: users.name,
        username: users.username,
        role: users.role,
      })
      .from(userClientAssignments)
      .innerJoin(users, eq(userClientAssignments.userId, users.id))
      .where(eq(userClientAssignments.clientId, clientId)),
    ctx.role === 'employee'
      ? Promise.resolve([])
      : db
          .select({
            id: users.id,
            name: users.name,
            username: users.username,
            status: users.status,
            mustChangePassword: users.mustChangePassword,
          })
          .from(users)
          .where(and(eq(users.clientId, clientId), eq(users.role, 'client'))),
  ]);

  const contracts = await hydrateContracts(db, contractRows);
  return { client, contracts, assignedStaff, clientLogins };
}

export async function updateClient(
  db: AppDatabase,
  ctx: AuthContext,
  clientId: string,
  patch: Partial<{
    businessName: string;
    contactName: string;
    phone: string;
    email: string | null;
    billingAddress: string | null;
    gstin: string | null;
    status: ClientStatus;
    ownerUserId: string | null;
    notes: string | null;
    autoRemindersEnabled: boolean;
    reminderMode: ClientReminderMode;
    remindersPausedUntil: string | null;
    remindersPauseReason: string | null;
  }>,
): Promise<ClientSummary> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, clientId);

  const existingRows = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
  const existing = existingRows[0];
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(clients)
      .set({
        businessName: patch.businessName !== undefined ? patch.businessName.trim() : existing.businessName,
        contactName: patch.contactName !== undefined ? patch.contactName.trim() : existing.contactName,
        phone: patch.phone !== undefined ? patch.phone.trim() : existing.phone,
        email:
          patch.email !== undefined
            ? patch.email
              ? patch.email.trim().toLowerCase()
              : null
            : existing.email,
        billingAddress:
          patch.billingAddress !== undefined
            ? patch.billingAddress?.trim() || null
            : existing.billingAddress,
        gstin: patch.gstin !== undefined ? patch.gstin?.trim() || null : existing.gstin,
        status: patch.status ?? existing.status,
        ownerUserId:
          patch.ownerUserId !== undefined ? patch.ownerUserId || null : existing.ownerUserId,
        notes: patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes,
        autoRemindersEnabled:
          patch.autoRemindersEnabled !== undefined
            ? patch.autoRemindersEnabled
            : existing.autoRemindersEnabled,
        reminderMode: patch.reminderMode ?? existing.reminderMode,
        remindersPausedUntil:
          patch.remindersPausedUntil !== undefined
            ? patch.remindersPausedUntil || null
            : existing.remindersPausedUntil,
        remindersPauseReason:
          patch.remindersPauseReason !== undefined
            ? patch.remindersPauseReason?.trim() || null
            : existing.remindersPauseReason,
        updatedAt: new Date(),
      })
      .where(eq(clients.id, clientId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'client.updated',
      entityType: 'client',
      entityId: clientId,
      beforeJson: { businessName: existing.businessName, status: existing.status },
      afterJson: { businessName: row.businessName, status: row.status },
    });

    return row;
  });

  return toClientSummary(updated);
}

export async function assignClientUser(
  db: AppDatabase,
  ctx: AuthContext,
  clientId: string,
  targetUserId: string,
): Promise<void> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, clientId);

  const [clientRow] = await db.select().from(clients).where(eq(clients.id, clientId)).limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  const [targetUser] = await db.select().from(users).where(eq(users.id, targetUserId)).limit(1);
  if (!targetUser) {
    throw new AppError(404, 'NOT_FOUND', 'User not found');
  }
  if (targetUser.role === 'client') {
    throw new AppError(422, 'VALIDATION_ERROR', 'Client accounts cannot be assigned as staff');
  }
  if (ctx.role === 'admin_manager' && targetUser.role !== 'employee') {
    throw new AppError(403, 'FORBIDDEN', 'Managers can only assign employees to clients');
  }

  await db.transaction(async (tx) => {
    await tx
      .insert(userClientAssignments)
      .values({
        userId: targetUserId,
        clientId,
        assignedBy: ctx.userId,
      })
      .onConflictDoNothing();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'client.staff_assigned',
      entityType: 'client',
      entityId: clientId,
      afterJson: { assignedUserId: targetUserId, role: targetUser.role },
    });
  });
}

export async function removeClientUserAssignment(
  db: AppDatabase,
  ctx: AuthContext,
  clientId: string,
  targetUserId: string,
): Promise<void> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, clientId);

  await db.transaction(async (tx) => {
    await tx
      .delete(userClientAssignments)
      .where(
        and(
          eq(userClientAssignments.clientId, clientId),
          eq(userClientAssignments.userId, targetUserId),
        ),
      );

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'client.staff_unassigned',
      entityType: 'client',
      entityId: clientId,
      beforeJson: { assignedUserId: targetUserId },
    });
  });
}

export async function listPackages(
  db: AppDatabase,
  ctx: AuthContext,
  options: { activeOnly?: boolean } = {},
) {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const whereClause = options.activeOnly ? eq(packages.active, true) : undefined;
  return db.select().from(packages).where(whereClause).orderBy(desc(packages.createdAt));
}

export async function createPackageTemplate(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    name: string;
    description?: string | null;
    durationDays: number;
    templatePricePaise: number;
    adManagementFeePaise: number;
    includedAdBudgetPaise?: number;
    platforms: string[];
    defaultDeliverables: PackageDeliverableTemplate[];
    exclusions?: string | null;
    paymentSchedule?: string | null;
    active: boolean;
  },
) {
  requireOwnerApproval(ctx);

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(packages)
      .values({
        name: input.name.trim(),
        description: input.description?.trim() || null,
        durationDays: input.durationDays,
        templatePricePaise: input.templatePricePaise,
        adManagementFeePaise: input.adManagementFeePaise,
        includedAdBudgetPaise: input.includedAdBudgetPaise ?? 0,
        platformsJson: input.platforms,
        defaultDeliverablesJson: input.defaultDeliverables,
        exclusions: input.exclusions?.trim() || null,
        paymentSchedule: input.paymentSchedule?.trim() || null,
        version: 1,
        active: input.active,
        createdBy: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'package.created',
      entityType: 'package',
      entityId: row.id,
      afterJson: { name: row.name, templatePricePaise: row.templatePricePaise, version: row.version },
    });

    return row;
  });
}

export async function updatePackageTemplate(
  db: AppDatabase,
  ctx: AuthContext,
  packageId: string,
  patch: Partial<{
    name: string;
    description: string | null;
    durationDays: number;
    templatePricePaise: number;
    adManagementFeePaise: number;
    includedAdBudgetPaise: number;
    platforms: string[];
    defaultDeliverables: PackageDeliverableTemplate[];
    exclusions: string | null;
    paymentSchedule: string | null;
    active: boolean;
  }>,
) {
  requireOwnerApproval(ctx);

  const [existing] = await db.select().from(packages).where(eq(packages.id, packageId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Package template not found');
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(packages)
      .set({
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        description:
          patch.description !== undefined ? patch.description?.trim() || null : existing.description,
        durationDays: patch.durationDays ?? existing.durationDays,
        templatePricePaise: patch.templatePricePaise ?? existing.templatePricePaise,
        adManagementFeePaise: patch.adManagementFeePaise ?? existing.adManagementFeePaise,
        includedAdBudgetPaise:
          patch.includedAdBudgetPaise ?? existing.includedAdBudgetPaise,
        platformsJson: patch.platforms ?? existing.platformsJson,
        defaultDeliverablesJson: patch.defaultDeliverables ?? existing.defaultDeliverablesJson,
        exclusions:
          patch.exclusions !== undefined ? patch.exclusions?.trim() || null : existing.exclusions,
        paymentSchedule:
          patch.paymentSchedule !== undefined
            ? patch.paymentSchedule?.trim() || null
            : existing.paymentSchedule,
        active: patch.active ?? existing.active,
        version: existing.version + 1,
        updatedAt: new Date(),
      })
      .where(eq(packages.id, packageId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'package.updated',
      entityType: 'package',
      entityId: row.id,
      beforeJson: {
        templatePricePaise: existing.templatePricePaise,
        version: existing.version,
        active: existing.active,
      },
      afterJson: {
        templatePricePaise: row.templatePricePaise,
        version: row.version,
        active: row.active,
      },
    });

    return row;
  });
}

export async function listContracts(
  db: AppDatabase,
  ctx: AuthContext,
  params: { clientId?: string; pendingApprovalOnly?: boolean } = {},
): Promise<ContractWithDeliverables[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const conditions = [];
  if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(clientContracts.clientId, assigned));
  }
  if (params.clientId) {
    conditions.push(eq(clientContracts.clientId, params.clientId));
  }
  if (params.pendingApprovalOnly) {
    conditions.push(eq(clientContracts.approvalStatus, 'pending_owner_approval'));
  }

  const rows = await db
    .select()
    .from(clientContracts)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(clientContracts.createdAt));

  return hydrateContracts(db, rows);
}

export async function getContractById(
  db: AppDatabase,
  ctx: AuthContext,
  contractId: string,
): Promise<ContractWithDeliverables> {
  const [row] = await db
    .select()
    .from(clientContracts)
    .where(eq(clientContracts.id, contractId))
    .limit(1);
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Contract not found');
  }
  await assertScopedClientAccess(db, ctx, row.clientId);
  const [hydrated] = await hydrateContracts(db, [row]);
  return hydrated;
}

export async function getActiveContractForClient(
  db: AppDatabase,
  ctx: AuthContext,
  clientId: string,
): Promise<ContractWithDeliverables | null> {
  await assertScopedClientAccess(db, ctx, clientId);
  const rows = await db
    .select()
    .from(clientContracts)
    .where(
      and(
        eq(clientContracts.clientId, clientId),
        eq(clientContracts.approvalStatus, 'approved'),
        eq(clientContracts.lifecycleStatus, 'active'),
      ),
    )
    .orderBy(desc(clientContracts.startDate), desc(clientContracts.createdAt))
    .limit(1);
  if (!rows[0]) return null;
  const [hydrated] = await hydrateContracts(db, [rows[0]]);
  return hydrated;
}

export async function assignContractToClient(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    packageId?: string | null;
    packageName?: string;
    agreedPricePaise?: number;
    discountPaise?: number;
    adManagementFeePaise?: number;
    includedAdBudgetPaise?: number;
    durationDays?: number;
    startDate: string;
    endDate?: string;
    renewalDate?: string | null;
    platforms?: string[];
    exclusions?: string | null;
    paymentSchedule?: string | null;
    deliverables?: PackageDeliverableTemplate[];
  },
): Promise<ContractWithDeliverables> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, input.clientId);

  const [clientRow] = await db.select().from(clients).where(eq(clients.id, input.clientId)).limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  let template: typeof packages.$inferSelect | null = null;
  if (input.packageId) {
    const [pkgRow] = await db.select().from(packages).where(eq(packages.id, input.packageId)).limit(1);
    if (!pkgRow) {
      throw new AppError(404, 'NOT_FOUND', 'Package template not found');
    }
    if (!pkgRow.active) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Inactive package template cannot be assigned');
    }
    template = pkgRow;
  }

  const packageName = (input.packageName ?? template?.name ?? '').trim();
  const agreedPricePaise = input.agreedPricePaise ?? template?.templatePricePaise;
  const durationDays = input.durationDays ?? template?.durationDays;
  if (!packageName || agreedPricePaise === undefined || durationDays === undefined) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Custom contracts require packageName, agreedPricePaise, and durationDays',
    );
  }

  const discountPaise = input.discountPaise ?? 0;
  const netPricePaise = computeNetPricePaise(agreedPricePaise, discountPaise);
  const adManagementFeePaise = input.adManagementFeePaise ?? template?.adManagementFeePaise ?? 0;
  const includedAdBudgetPaise = input.includedAdBudgetPaise ?? template?.includedAdBudgetPaise ?? 0;
  const endDate = input.endDate ?? computeDefaultEndDateIso(input.startDate, durationDays);
  if (endDate < input.startDate) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Contract end date cannot precede start date');
  }
  const renewalDate =
    input.renewalDate !== undefined ? input.renewalDate || null : addDaysIso(endDate, 1);

  const deliverableTemplates = input.deliverables ?? template?.defaultDeliverablesJson ?? [];
  const isOwner = ctx.role === 'super_admin';
  const approvalStatus: ContractApprovalStatus = isOwner ? 'approved' : 'pending_owner_approval';

  const contractId = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(clientContracts)
      .values({
        clientId: input.clientId,
        packageId: template?.id ?? null,
        packageVersion: template?.version ?? null,
        packageName,
        agreedPricePaise,
        discountPaise,
        netPricePaise,
        adManagementFeePaise,
        includedAdBudgetPaise,
        durationDays,
        startDate: input.startDate,
        endDate,
        renewalDate,
        platformsJson: input.platforms ?? template?.platformsJson ?? [],
        exclusions:
          input.exclusions !== undefined
            ? input.exclusions?.trim() || null
            : template?.exclusions ?? null,
        paymentSchedule:
          input.paymentSchedule !== undefined
            ? input.paymentSchedule?.trim() || null
            : template?.paymentSchedule ?? null,
        version: 1,
        lifecycleStatus: 'active',
        approvalStatus,
        approvedBy: isOwner ? ctx.userId : null,
        approvedAt: isOwner ? new Date() : null,
        createdBy: ctx.userId,
      })
      .returning();

    if (deliverableTemplates.length > 0) {
      await tx.insert(deliverables).values(
        deliverableTemplates.map((d) => ({
          contractId: inserted.id,
          clientId: input.clientId,
          serviceName: d.serviceName.trim(),
          quantity: d.quantity,
          period: d.period,
          usageCount: 0,
        })),
      );
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: isOwner ? 'contract.created' : 'contract.proposed',
      entityType: 'client_contract',
      entityId: inserted.id,
      afterJson: {
        clientId: inserted.clientId,
        packageName: inserted.packageName,
        netPricePaise: inserted.netPricePaise,
        approvalStatus: inserted.approvalStatus,
      },
    });

    return inserted.id;
  });

  return getContractById(db, ctx, contractId);
}

export async function updateContractOrProposeEdit(
  db: AppDatabase,
  ctx: AuthContext,
  contractId: string,
  patch: Omit<PendingContractPatch, 'proposedByUserId' | 'proposedAt'>,
): Promise<ContractWithDeliverables> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(clientContracts)
    .where(eq(clientContracts.id, contractId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Contract not found');
  }
  await assertScopedClientAccess(db, ctx, existing.clientId);

  const nextAgreed = patch.agreedPricePaise ?? existing.agreedPricePaise;
  const nextDiscount = patch.discountPaise ?? existing.discountPaise;
  const nextNet = computeNetPricePaise(nextAgreed, nextDiscount);
  const nextStart = patch.startDate ?? existing.startDate;
  const nextEnd = patch.endDate ?? existing.endDate;
  if (nextEnd < nextStart) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Contract end date cannot precede start date');
  }

  if (ctx.role === 'super_admin') {
    await db.transaction(async (tx) => {
      await tx
        .update(clientContracts)
        .set({
          packageName: patch.packageName?.trim() || existing.packageName,
          agreedPricePaise: nextAgreed,
          discountPaise: nextDiscount,
          netPricePaise: nextNet,
          adManagementFeePaise: patch.adManagementFeePaise ?? existing.adManagementFeePaise,
          includedAdBudgetPaise:
            patch.includedAdBudgetPaise ?? existing.includedAdBudgetPaise,
          durationDays: patch.durationDays ?? existing.durationDays,
          startDate: nextStart,
          endDate: nextEnd,
          renewalDate:
            patch.renewalDate !== undefined ? patch.renewalDate || null : existing.renewalDate,
          platformsJson: patch.platforms ?? existing.platformsJson,
          exclusions:
            patch.exclusions !== undefined ? patch.exclusions?.trim() || null : existing.exclusions,
          paymentSchedule:
            patch.paymentSchedule !== undefined
              ? patch.paymentSchedule?.trim() || null
              : existing.paymentSchedule,
          lifecycleStatus: patch.lifecycleStatus ?? existing.lifecycleStatus,
          statusReason:
            patch.statusReason !== undefined
              ? patch.statusReason?.trim() || null
              : existing.statusReason,
          approvalStatus: 'approved',
          pendingPatchJson: null,
          approvedBy: ctx.userId,
          approvedAt: new Date(),
          version: existing.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(clientContracts.id, contractId));

      if (patch.deliverables) {
        await tx.delete(deliverables).where(eq(deliverables.contractId, contractId));
        if (patch.deliverables.length > 0) {
          await tx.insert(deliverables).values(
            patch.deliverables.map((d) => ({
              contractId,
              clientId: existing.clientId,
              serviceName: d.serviceName.trim(),
              quantity: d.quantity,
              period: d.period,
              usageCount: 0,
            })),
          );
        }
      }

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'contract.updated',
        entityType: 'client_contract',
        entityId: contractId,
        beforeJson: {
          netPricePaise: existing.netPricePaise,
          lifecycleStatus: existing.lifecycleStatus,
          version: existing.version,
        },
        afterJson: {
          netPricePaise: nextNet,
          lifecycleStatus: patch.lifecycleStatus ?? existing.lifecycleStatus,
          version: existing.version + 1,
        },
      });
    });

    return getContractById(db, ctx, contractId);
  }

  // Manager flow: preserve active contract terms and record pending Owner approval
  const pendingPatch: PendingContractPatch = {
    ...patch,
    proposedByUserId: ctx.userId,
    proposedAt: new Date().toISOString(),
  };

  await db.transaction(async (tx) => {
    await tx
      .update(clientContracts)
      .set({
        approvalStatus: 'pending_owner_approval',
        pendingPatchJson: pendingPatch,
        updatedAt: new Date(),
      })
      .where(eq(clientContracts.id, contractId));

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'contract.edit_proposed',
      entityType: 'client_contract',
      entityId: contractId,
      afterJson: pendingPatch,
    });
  });

  return getContractById(db, ctx, contractId);
}

export async function reviewContractApproval(
  db: AppDatabase,
  ctx: AuthContext,
  contractId: string,
  input: { decision: 'approve' | 'reject'; reason?: string | null },
): Promise<ContractWithDeliverables> {
  requireOwnerApproval(ctx);

  const [existing] = await db
    .select()
    .from(clientContracts)
    .where(eq(clientContracts.id, contractId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Contract not found');
  }
  if (existing.approvalStatus !== 'pending_owner_approval') {
    throw new AppError(409, 'CONFLICT', 'This contract is not awaiting Owner approval');
  }

  const pendingPatch = existing.pendingPatchJson;

  await db.transaction(async (tx) => {
    if (pendingPatch) {
      if (input.decision === 'approve') {
        const nextAgreed = pendingPatch.agreedPricePaise ?? existing.agreedPricePaise;
        const nextDiscount = pendingPatch.discountPaise ?? existing.discountPaise;
        const nextNet = computeNetPricePaise(nextAgreed, nextDiscount);

        await tx
          .update(clientContracts)
          .set({
            packageName: pendingPatch.packageName?.trim() || existing.packageName,
            agreedPricePaise: nextAgreed,
            discountPaise: nextDiscount,
            netPricePaise: nextNet,
            adManagementFeePaise: pendingPatch.adManagementFeePaise ?? existing.adManagementFeePaise,
            includedAdBudgetPaise:
              pendingPatch.includedAdBudgetPaise ?? existing.includedAdBudgetPaise,
            durationDays: pendingPatch.durationDays ?? existing.durationDays,
            startDate: pendingPatch.startDate ?? existing.startDate,
            endDate: pendingPatch.endDate ?? existing.endDate,
            renewalDate:
              pendingPatch.renewalDate !== undefined
                ? pendingPatch.renewalDate
                : existing.renewalDate,
            platformsJson: pendingPatch.platforms ?? existing.platformsJson,
            exclusions:
              pendingPatch.exclusions !== undefined ? pendingPatch.exclusions : existing.exclusions,
            paymentSchedule:
              pendingPatch.paymentSchedule !== undefined
                ? pendingPatch.paymentSchedule
                : existing.paymentSchedule,
            lifecycleStatus: pendingPatch.lifecycleStatus ?? existing.lifecycleStatus,
            statusReason:
              pendingPatch.statusReason !== undefined
                ? pendingPatch.statusReason
                : existing.statusReason,
            approvalStatus: 'approved',
            pendingPatchJson: null,
            approvedBy: ctx.userId,
            approvedAt: new Date(),
            version: existing.version + 1,
            updatedAt: new Date(),
          })
          .where(eq(clientContracts.id, contractId));

        if (pendingPatch.deliverables) {
          await tx.delete(deliverables).where(eq(deliverables.contractId, contractId));
          if (pendingPatch.deliverables.length > 0) {
            await tx.insert(deliverables).values(
              pendingPatch.deliverables.map((d) => ({
                contractId,
                clientId: existing.clientId,
                serviceName: d.serviceName.trim(),
                quantity: d.quantity,
                period: d.period,
                usageCount: 0,
              })),
            );
          }
        }

        await recordAuditLog(tx, {
          actorUserId: ctx.userId,
          action: 'contract.approved',
          entityType: 'client_contract',
          entityId: contractId,
          beforeJson: { netPricePaise: existing.netPricePaise, version: existing.version },
          afterJson: { netPricePaise: nextNet, version: existing.version + 1 },
        });
      } else {
        // Rejected edit on an already-approved contract restores active approved state
        await tx
          .update(clientContracts)
          .set({
            approvalStatus: 'approved',
            pendingPatchJson: null,
            statusReason: input.reason?.trim() || existing.statusReason,
            updatedAt: new Date(),
          })
          .where(eq(clientContracts.id, contractId));

        await recordAuditLog(tx, {
          actorUserId: ctx.userId,
          action: 'contract.edit_rejected',
          entityType: 'client_contract',
          entityId: contractId,
          beforeJson: pendingPatch,
          afterJson: { reason: input.reason?.trim() || null },
        });
      }
      return;
    }

    // Brand-new contract approval / rejection
    if (input.decision === 'approve') {
      await tx
        .update(clientContracts)
        .set({
          approvalStatus: 'approved',
          approvedBy: ctx.userId,
          approvedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(clientContracts.id, contractId));

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'contract.approved',
        entityType: 'client_contract',
        entityId: contractId,
        beforeJson: { approvalStatus: existing.approvalStatus },
        afterJson: { approvalStatus: 'approved' },
      });
    } else {
      await tx
        .update(clientContracts)
        .set({
          approvalStatus: 'rejected',
          statusReason: input.reason?.trim() || existing.statusReason,
          updatedAt: new Date(),
        })
        .where(eq(clientContracts.id, contractId));

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'contract.rejected',
        entityType: 'client_contract',
        entityId: contractId,
        beforeJson: { approvalStatus: existing.approvalStatus },
        afterJson: { approvalStatus: 'rejected', reason: input.reason?.trim() || null },
      });
    }
  });

  return getContractById(db, ctx, contractId);
}

export async function updateDeliverableUsage(
  db: AppDatabase,
  ctx: AuthContext,
  deliverableId: string,
  usageCount: number,
): Promise<DeliverableRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee']);

  const [existing] = await db
    .select()
    .from(deliverables)
    .where(eq(deliverables.id, deliverableId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Deliverable not found');
  }
  await assertScopedClientAccess(db, ctx, existing.clientId);

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(deliverables)
      .set({ usageCount, updatedAt: new Date() })
      .where(eq(deliverables.id, deliverableId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'deliverable.usage_updated',
      entityType: 'deliverable',
      entityId: deliverableId,
      beforeJson: { usageCount: existing.usageCount },
      afterJson: { usageCount: row.usageCount },
    });

    return row;
  });

  return toDeliverableRecord(updated);
}

export async function getClientPackageView(db: AppDatabase, ctx: AuthContext) {
  assertHasRole(ctx, ['client']);
  if (!ctx.clientId) {
    throw new AppError(403, 'FORBIDDEN', 'Client account is not bound to a client record');
  }

  const [clientRow] = await db.select().from(clients).where(eq(clients.id, ctx.clientId)).limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client record not found');
  }

  const contractRows = await db
    .select()
    .from(clientContracts)
    .where(
      and(
        eq(clientContracts.clientId, ctx.clientId),
        eq(clientContracts.approvalStatus, 'approved'),
      ),
    )
    .orderBy(desc(clientContracts.startDate), desc(clientContracts.createdAt));

  const contracts = await hydrateContracts(db, contractRows);
  const activeContract =
    contracts.find((c) => c.lifecycleStatus === 'active') ?? contracts[0] ?? null;

  const requests = await db
    .select()
    .from(contractRequests)
    .where(eq(contractRequests.clientId, ctx.clientId))
    .orderBy(desc(contractRequests.createdAt));

  return {
    client: toClientSummary(clientRow),
    activeContract,
    contracts,
    requests,
  };
}

export async function createClientContractRequest(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    contractId: string;
    requestType: ContractRequestType;
    details: string;
  },
) {
  assertHasRole(ctx, ['client']);
  if (!ctx.clientId) {
    throw new AppError(403, 'FORBIDDEN', 'Client account is not bound to a client record');
  }

  const [contract] = await db
    .select()
    .from(clientContracts)
    .where(eq(clientContracts.id, input.contractId))
    .limit(1);
  if (!contract) {
    throw new AppError(404, 'NOT_FOUND', 'Contract not found');
  }

  assertClientAccess(ctx, contract.clientId);

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(contractRequests)
      .values({
        clientId: ctx.clientId!,
        contractId: contract.id,
        requestedByUserId: ctx.userId,
        requestType: input.requestType,
        details: input.details.trim(),
        status: 'open',
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'contract_request.created',
      entityType: 'contract_request',
      entityId: row.id,
      afterJson: {
        clientId: row.clientId,
        contractId: row.contractId,
        requestType: row.requestType,
      },
    });

    return row;
  });
}

export async function listContractRequests(db: AppDatabase, ctx: AuthContext) {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const assigned = ctx.role === 'super_admin' ? null : await listAssignedClientIds(db, ctx.userId);
  if (assigned && assigned.length === 0) return [];

  return db
    .select({
      id: contractRequests.id,
      clientId: contractRequests.clientId,
      clientName: clients.businessName,
      contractId: contractRequests.contractId,
      packageName: clientContracts.packageName,
      requestType: contractRequests.requestType,
      details: contractRequests.details,
      status: contractRequests.status,
      reviewNotes: contractRequests.reviewNotes,
      createdAt: contractRequests.createdAt,
    })
    .from(contractRequests)
    .innerJoin(clients, eq(contractRequests.clientId, clients.id))
    .innerJoin(clientContracts, eq(contractRequests.contractId, clientContracts.id))
    .where(assigned ? inArray(contractRequests.clientId, assigned) : undefined)
    .orderBy(desc(contractRequests.createdAt));
}

export async function reviewClientContractRequest(
  db: AppDatabase,
  ctx: AuthContext,
  requestId: string,
  input: { status: Exclude<ContractRequestStatus, 'open'>; reviewNotes?: string | null },
) {
  requireOwnerApproval(ctx);

  const [existing] = await db
    .select()
    .from(contractRequests)
    .where(eq(contractRequests.id, requestId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Contract request not found');
  }

  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(contractRequests)
      .set({
        status: input.status,
        reviewedBy: ctx.userId,
        reviewedAt: new Date(),
        reviewNotes: input.reviewNotes?.trim() || null,
        updatedAt: new Date(),
      })
      .where(eq(contractRequests.id, requestId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'contract_request.reviewed',
      entityType: 'contract_request',
      entityId: row.id,
      beforeJson: { status: existing.status },
      afterJson: { status: row.status, reviewNotes: row.reviewNotes },
    });

    return row;
  });
}
