import { and, asc, desc, eq, inArray, or } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import { clients, projects, shoots, taskTemplates, tasks, users, workItems } from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { addDaysIso, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  assertClientAccess,
  assertHasRole,
  requireOwnerApproval,
} from '@/modules/identity-access/guards';
import type { AuthContext, Role } from '@/modules/identity-access/types';
import type { OperationsSummaryMetrics } from './contracts';
import type {
  ShootRecord,
  ShootShotItem,
  ShootStatus,
  StaffWorkloadRow,
  TaskChecklistItem,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  TaskTemplateItem,
  TaskTemplateRecord,
} from './types';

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

async function loadNamesLookup(db: DbExecutor, clientIds: string[], projectIds: string[], userIds: string[]) {
  const uniqueClients = Array.from(new Set(clientIds.filter(Boolean)));
  const uniqueProjects = Array.from(new Set(projectIds.filter(Boolean)));
  const uniqueUsers = Array.from(new Set(userIds.filter(Boolean)));

  const [clientRows, projectRows, userRows] = await Promise.all([
    uniqueClients.length > 0
      ? db
          .select({ id: clients.id, businessName: clients.businessName })
          .from(clients)
          .where(inArray(clients.id, uniqueClients))
      : Promise.resolve([]),
    uniqueProjects.length > 0
      ? db
          .select({ id: projects.id, name: projects.name })
          .from(projects)
          .where(inArray(projects.id, uniqueProjects))
      : Promise.resolve([]),
    uniqueUsers.length > 0
      ? db
          .select({ id: users.id, name: users.name, role: users.role })
          .from(users)
          .where(inArray(users.id, uniqueUsers))
      : Promise.resolve([]),
  ]);

  return {
    clientNames: new Map(clientRows.map((c) => [c.id, c.businessName])),
    projectNames: new Map(projectRows.map((p) => [p.id, p.name])),
    userNames: new Map(userRows.map((u) => [u.id, { name: u.name, role: u.role }])),
  };
}

async function hydrateTasks(
  db: DbExecutor,
  rows: (typeof tasks.$inferSelect)[],
): Promise<TaskRecord[]> {
  if (rows.length === 0) return [];
  const todayIso = getIstTodayIso();
  const { clientNames, projectNames, userNames } = await loadNamesLookup(
    db,
    rows.map((r) => r.clientId),
    rows.map((r) => r.projectId),
    rows.map((r) => r.assignedUserId ?? '').filter(Boolean),
  );

  return rows.map((row) => {
    const isClosed = row.status === 'done';
    return {
      ...row,
      projectName: projectNames.get(row.projectId) ?? 'Project',
      clientName: clientNames.get(row.clientId) ?? 'Client',
      assignedUserName: row.assignedUserId ? (userNames.get(row.assignedUserId)?.name ?? null) : null,
      isOverdue: !isClosed && row.dueDate < todayIso,
      isDueToday: !isClosed && row.dueDate === todayIso,
    };
  });
}

async function hydrateShoots(
  db: DbExecutor,
  rows: (typeof shoots.$inferSelect)[],
): Promise<ShootRecord[]> {
  if (rows.length === 0) return [];
  const { clientNames, projectNames, userNames } = await loadNamesLookup(
    db,
    rows.map((r) => r.clientId),
    rows.map((r) => r.projectId ?? '').filter(Boolean),
    rows.flatMap((r) => r.crewUserIdsJson),
  );

  return rows.map((row) => ({
    ...row,
    clientName: clientNames.get(row.clientId) ?? 'Client',
    projectName: row.projectId ? (projectNames.get(row.projectId) ?? null) : null,
    crewNames: row.crewUserIdsJson.map((uid) => userNames.get(uid)?.name ?? 'Staff'),
  }));
}

async function validateActiveStaffIds(db: AppDatabase, userIds: string[]): Promise<void> {
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length === 0) return;

  const staffRows = await db
    .select({ id: users.id, role: users.role, status: users.status })
    .from(users)
    .where(inArray(users.id, unique));

  if (staffRows.length !== unique.length) {
    throw new AppError(422, 'VALIDATION_ERROR', 'One or more assigned users were not found');
  }
  for (const s of staffRows) {
    if (s.status !== 'active' || s.role === 'client') {
      throw new AppError(422, 'VALIDATION_ERROR', 'Tasks and shoot crew must be active agency staff');
    }
  }
}

export async function listTasks(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string; projectId?: string; status?: TaskStatus; overdueOnly?: boolean },
): Promise<TaskRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee']);

  if (filter?.clientId) {
    await assertScopedClientAccess(db, ctx, filter.clientId);
  }

  const conditions = [];
  if (filter?.clientId) {
    conditions.push(eq(tasks.clientId, filter.clientId));
  } else if (ctx.role === 'admin_manager') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(tasks.clientId, assigned));
  } else if (ctx.role === 'employee') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length > 0) {
      conditions.push(or(inArray(tasks.clientId, assigned), eq(tasks.assignedUserId, ctx.userId)));
    } else {
      conditions.push(eq(tasks.assignedUserId, ctx.userId));
    }
  }

  if (filter?.projectId) conditions.push(eq(tasks.projectId, filter.projectId));
  if (filter?.status) conditions.push(eq(tasks.status, filter.status));

  const rows = await db
    .select()
    .from(tasks)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(tasks.dueDate), desc(tasks.createdAt));

  const hydrated = await hydrateTasks(db, rows);
  return filter?.overdueOnly ? hydrated.filter((t) => t.isOverdue) : hydrated;
}

export async function createTask(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    projectId: string;
    workItemId?: string | null;
    title: string;
    priority?: TaskPriority;
    status?: TaskStatus;
    startDate: string;
    dueDate: string;
    assignedUserId?: string | null;
    checklist?: TaskChecklistItem[];
    notes?: string | null;
  },
): Promise<TaskRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [project] = await db
    .select({ id: projects.id, clientId: projects.clientId })
    .from(projects)
    .where(eq(projects.id, input.projectId))
    .limit(1);
  if (!project) {
    throw new AppError(404, 'NOT_FOUND', 'Project not found');
  }
  await assertScopedClientAccess(db, ctx, project.clientId);

  if (input.workItemId) {
    const [item] = await db
      .select({ id: workItems.id, projectId: workItems.projectId })
      .from(workItems)
      .where(eq(workItems.id, input.workItemId))
      .limit(1);
    if (!item || item.projectId !== project.id) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Work item does not belong to selected project');
    }
  }
  if (input.assignedUserId) {
    await validateActiveStaffIds(db, [input.assignedUserId]);
  }

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(tasks)
      .values({
        projectId: project.id,
        clientId: project.clientId,
        workItemId: input.workItemId ?? null,
        title: input.title.trim(),
        priority: input.priority ?? 'medium',
        status: input.status ?? 'todo',
        startDate: input.startDate,
        dueDate: input.dueDate,
        assignedUserId: input.assignedUserId ?? null,
        checklistJson: input.checklist ?? [],
        notes: input.notes?.trim() || null,
        createdBy: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'task.created',
      entityType: 'task',
      entityId: row.id,
      afterJson: { clientId: row.clientId, projectId: row.projectId, title: row.title },
    });

    return row;
  });

  const [hydrated] = await hydrateTasks(db, [inserted]);
  return hydrated;
}

export async function updateTask(
  db: AppDatabase,
  ctx: AuthContext,
  taskId: string,
  patch: {
    title?: string;
    priority?: TaskPriority;
    status?: TaskStatus;
    startDate?: string;
    dueDate?: string;
    assignedUserId?: string | null;
    checklist?: TaskChecklistItem[];
    notes?: string | null;
  },
): Promise<TaskRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee']);

  const [existing] = await db.select().from(tasks).where(eq(tasks.id, taskId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Task not found');
  }

  if (ctx.role === 'employee') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (!assigned.includes(existing.clientId) && existing.assignedUserId !== ctx.userId) {
      throw new AppError(403, 'FORBIDDEN', 'This task is not assigned to your account');
    }
    const restricted =
      patch.title !== undefined ||
      patch.priority !== undefined ||
      patch.startDate !== undefined ||
      patch.dueDate !== undefined ||
      patch.assignedUserId !== undefined;
    if (restricted) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Employees can only update status, checklist items, and notes',
      );
    }
  } else {
    await assertScopedClientAccess(db, ctx, existing.clientId);
  }

  if (patch.assignedUserId) {
    await validateActiveStaffIds(db, [patch.assignedUserId]);
  }

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(tasks)
      .set({
        title: patch.title !== undefined ? patch.title.trim() : existing.title,
        priority: patch.priority ?? existing.priority,
        status: patch.status ?? existing.status,
        startDate: patch.startDate ?? existing.startDate,
        dueDate: patch.dueDate ?? existing.dueDate,
        assignedUserId:
          patch.assignedUserId !== undefined ? patch.assignedUserId : existing.assignedUserId,
        checklistJson: patch.checklist ?? existing.checklistJson,
        notes: patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, taskId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'task.updated',
      entityType: 'task',
      entityId: row.id,
      beforeJson: { status: existing.status },
      afterJson: { status: row.status },
    });

    return row;
  });

  const [hydrated] = await hydrateTasks(db, [updated]);
  return hydrated;
}

export async function listTaskTemplates(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<TaskTemplateRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  return db.select().from(taskTemplates).orderBy(desc(taskTemplates.createdAt));
}

export async function createTaskTemplate(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    name: string;
    description?: string | null;
    defaultTasks: TaskTemplateItem[];
  },
): Promise<TaskTemplateRecord> {
  requireOwnerApproval(ctx);

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(taskTemplates)
      .values({
        name: input.name.trim(),
        description: input.description?.trim() || null,
        defaultTasksJson: input.defaultTasks,
        active: true,
        createdBy: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'task_template.created',
      entityType: 'task_template',
      entityId: row.id,
      afterJson: { name: row.name, taskCount: row.defaultTasksJson.length },
    });

    return row;
  });
}

export async function applyTaskTemplate(
  db: AppDatabase,
  ctx: AuthContext,
  templateId: string,
  input: { projectId: string; startDate: string; assignedUserId?: string | null },
): Promise<TaskRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [template] = await db
    .select()
    .from(taskTemplates)
    .where(eq(taskTemplates.id, templateId))
    .limit(1);
  if (!template || !template.active) {
    throw new AppError(404, 'NOT_FOUND', 'Active task template not found');
  }

  const [project] = await db
    .select({ id: projects.id, clientId: projects.clientId })
    .from(projects)
    .where(eq(projects.id, input.projectId))
    .limit(1);
  if (!project) {
    throw new AppError(404, 'NOT_FOUND', 'Target project not found');
  }
  await assertScopedClientAccess(db, ctx, project.clientId);

  if (input.assignedUserId) {
    await validateActiveStaffIds(db, [input.assignedUserId]);
  }

  const createdRows = await db.transaction(async (tx) => {
    const inserted: (typeof tasks.$inferSelect)[] = [];
    for (const tplItem of template.defaultTasksJson) {
      const checklist: TaskChecklistItem[] = tplItem.checklistLabels.map((label, idx) => ({
        id: `chk_${idx + 1}`,
        label,
        done: false,
      }));
      const dueDate = addDaysIso(input.startDate, tplItem.offsetDueDays);

      const [row] = await tx
        .insert(tasks)
        .values({
          projectId: project.id,
          clientId: project.clientId,
          title: tplItem.title,
          priority: tplItem.priority,
          status: 'todo',
          startDate: input.startDate,
          dueDate,
          assignedUserId: input.assignedUserId ?? null,
          checklistJson: checklist,
          createdBy: ctx.userId,
        })
        .returning();
      inserted.push(row);
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'task_template.applied',
      entityType: 'task_template',
      entityId: template.id,
      afterJson: { projectId: project.id, tasksCreated: inserted.length },
    });

    return inserted;
  });

  return hydrateTasks(db, createdRows);
}

export async function listShoots(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string; status?: ShootStatus },
): Promise<ShootRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee', 'client']);

  if (filter?.clientId) {
    await assertScopedClientAccess(db, ctx, filter.clientId);
  }

  const conditions = [];
  if (filter?.clientId) {
    conditions.push(eq(shoots.clientId, filter.clientId));
  } else if (ctx.role === 'client') {
    if (!ctx.clientId) {
      throw new AppError(403, 'FORBIDDEN', 'Client account is not bound to a client record');
    }
    conditions.push(eq(shoots.clientId, ctx.clientId));
  } else if (ctx.role === 'admin_manager') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(shoots.clientId, assigned));
  }
  if (filter?.status) {
    conditions.push(eq(shoots.status, filter.status));
  }

  const rows = await db
    .select()
    .from(shoots)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(shoots.shootDate), asc(shoots.shootTime));

  let visibleRows = rows;
  if (ctx.role === 'employee' && !filter?.clientId) {
    const assigned = new Set(await listAssignedClientIds(db, ctx.userId));
    visibleRows = rows.filter(
      (r) => assigned.has(r.clientId) || r.crewUserIdsJson.includes(ctx.userId),
    );
  }

  return hydrateShoots(db, visibleRows);
}

export async function createShoot(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    projectId?: string | null;
    title: string;
    shootDate: string;
    shootTime?: string;
    location: string;
    crewUserIds?: string[];
    shotList?: ShootShotItem[];
    notes?: string | null;
  },
): Promise<ShootRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, input.clientId);

  const [clientRow] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  if (input.projectId) {
    const [proj] = await db
      .select({ id: projects.id, clientId: projects.clientId })
      .from(projects)
      .where(eq(projects.id, input.projectId))
      .limit(1);
    if (!proj || proj.clientId !== input.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Project does not belong to this client');
    }
  }
  const crewIds = Array.from(new Set(input.crewUserIds ?? []));
  await validateActiveStaffIds(db, crewIds);

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(shoots)
      .values({
        clientId: input.clientId,
        projectId: input.projectId ?? null,
        title: input.title.trim(),
        shootDate: input.shootDate,
        shootTime: input.shootTime ?? '10:00',
        location: input.location.trim(),
        crewUserIdsJson: crewIds,
        shotListJson: input.shotList ?? [],
        status: 'scheduled',
        clientConfirmed: false,
        notes: input.notes?.trim() || null,
        createdBy: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'shoot.scheduled',
      entityType: 'shoot',
      entityId: row.id,
      afterJson: { clientId: row.clientId, shootDate: row.shootDate, title: row.title },
    });

    return row;
  });

  const [hydrated] = await hydrateShoots(db, [inserted]);
  return hydrated;
}

export async function updateShoot(
  db: AppDatabase,
  ctx: AuthContext,
  shootId: string,
  patch: {
    title?: string;
    shootDate?: string;
    shootTime?: string;
    location?: string;
    crewUserIds?: string[];
    shotList?: ShootShotItem[];
    status?: ShootStatus;
    notes?: string | null;
  },
): Promise<ShootRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee']);

  const [existing] = await db.select().from(shoots).where(eq(shoots.id, shootId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Shoot not found');
  }

  if (ctx.role === 'employee') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (!assigned.includes(existing.clientId) && !existing.crewUserIdsJson.includes(ctx.userId)) {
      throw new AppError(403, 'FORBIDDEN', 'This shoot is not assigned to your account');
    }
    const restricted =
      patch.title !== undefined ||
      patch.shootDate !== undefined ||
      patch.shootTime !== undefined ||
      patch.location !== undefined ||
      patch.crewUserIds !== undefined ||
      (patch.status !== undefined && patch.status !== 'completed');
    if (restricted) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Crew can only update shot-list progress, notes, or mark completed',
      );
    }
  } else {
    await assertScopedClientAccess(db, ctx, existing.clientId);
  }

  const nextCrew = patch.crewUserIds ? Array.from(new Set(patch.crewUserIds)) : existing.crewUserIdsJson;
  if (patch.crewUserIds) {
    await validateActiveStaffIds(db, nextCrew);
  }

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(shoots)
      .set({
        title: patch.title !== undefined ? patch.title.trim() : existing.title,
        shootDate: patch.shootDate ?? existing.shootDate,
        shootTime: patch.shootTime ?? existing.shootTime,
        location: patch.location !== undefined ? patch.location.trim() : existing.location,
        crewUserIdsJson: nextCrew,
        shotListJson: patch.shotList ?? existing.shotListJson,
        status: patch.status ?? existing.status,
        notes: patch.notes !== undefined ? patch.notes?.trim() || null : existing.notes,
        updatedAt: new Date(),
      })
      .where(eq(shoots.id, shootId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'shoot.updated',
      entityType: 'shoot',
      entityId: row.id,
      beforeJson: { status: existing.status, shootDate: existing.shootDate },
      afterJson: { status: row.status, shootDate: row.shootDate },
    });

    return row;
  });

  const [hydrated] = await hydrateShoots(db, [updated]);
  return hydrated;
}

export async function clientConfirmShoot(
  db: AppDatabase,
  ctx: AuthContext,
  shootId: string,
): Promise<ShootRecord> {
  assertHasRole(ctx, ['client']);

  const [existing] = await db.select().from(shoots).where(eq(shoots.id, shootId)).limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Shoot not found');
  }
  assertClientAccess(ctx, existing.clientId);

  if (existing.status === 'cancelled' || existing.status === 'completed') {
    throw new AppError(409, 'CONFLICT', 'Cannot confirm a cancelled or completed shoot');
  }

  const now = new Date();
  const updated = await db.transaction(async (tx) => {
    const nextStatus: ShootStatus =
      existing.status === 'scheduled' || existing.status === 'rescheduled'
        ? 'confirmed'
        : existing.status;

    const [row] = await tx
      .update(shoots)
      .set({
        clientConfirmed: true,
        clientConfirmedAt: now,
        clientConfirmedByUserId: ctx.userId,
        status: nextStatus,
        updatedAt: now,
      })
      .where(eq(shoots.id, shootId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'shoot.client_confirmed',
      entityType: 'shoot',
      entityId: row.id,
      afterJson: {
        clientConfirmed: true,
        clientConfirmedAt: now.toISOString(),
        status: row.status,
      },
    });

    return row;
  });

  const [hydrated] = await hydrateShoots(db, [updated]);
  return hydrated;
}

export async function getTeamWorkload(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<StaffWorkloadRow[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [staffRows, allTasks, allShoots] = await Promise.all([
    db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(and(eq(users.status, 'active'), inArray(users.role, ['super_admin', 'admin_manager', 'employee']))),
    listTasks(db, ctx),
    listShoots(db, ctx),
  ]);

  const todayIso = getIstTodayIso();
  const map = new Map<string, StaffWorkloadRow>();

  for (const s of staffRows) {
    map.set(s.id, {
      userId: s.id,
      name: s.name,
      role: s.role as Role,
      openTasksCount: 0,
      dueTodayCount: 0,
      overdueTasksCount: 0,
      upcomingShootsCount: 0,
    });
  }

  for (const t of allTasks) {
    if (t.status === 'done' || !t.assignedUserId) continue;
    const row = map.get(t.assignedUserId);
    if (!row) continue;
    row.openTasksCount++;
    if (t.isDueToday) row.dueTodayCount++;
    if (t.isOverdue) row.overdueTasksCount++;
  }

  for (const sh of allShoots) {
    if (sh.status === 'cancelled' || sh.status === 'completed' || sh.shootDate < todayIso) continue;
    for (const crewId of sh.crewUserIdsJson) {
      const row = map.get(crewId);
      if (row) row.upcomingShootsCount++;
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.openTasksCount - a.openTasksCount || a.name.localeCompare(b.name),
  );
}

export async function getOperationsSummary(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<OperationsSummaryMetrics> {
  const [taskList, shootList] = await Promise.all([
    ctx.role === 'client' ? Promise.resolve([]) : listTasks(db, ctx),
    listShoots(db, ctx),
  ]);

  const todayIso = getIstTodayIso();
  let openTasksCount = 0;
  let tasksDueTodayCount = 0;
  let overdueTasksCount = 0;

  for (const t of taskList) {
    if (t.status !== 'done') {
      openTasksCount++;
      if (t.isDueToday) tasksDueTodayCount++;
      if (t.isOverdue) overdueTasksCount++;
    }
  }

  let upcomingShootsCount = 0;
  let pendingClientConfirmShootsCount = 0;

  for (const s of shootList) {
    if (s.status !== 'cancelled' && s.status !== 'completed' && s.shootDate >= todayIso) {
      upcomingShootsCount++;
      if (!s.clientConfirmed) pendingClientConfirmShootsCount++;
    }
  }

  return {
    openTasksCount,
    tasksDueTodayCount,
    overdueTasksCount,
    upcomingShootsCount,
    pendingClientConfirmShootsCount,
  };
}
