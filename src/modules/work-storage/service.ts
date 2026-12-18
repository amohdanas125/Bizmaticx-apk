import crypto from 'node:crypto';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  clientContracts,
  clients,
  deliverables,
  files,
  projects,
  users,
  workComments,
  workItems,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { getAuthSecret } from '@/lib/env';
import {
  MAX_GENERAL_ASSET_BYTES,
  buildSafeObjectKey,
  validateClientAssetMetadata,
  validateClientAssetUpload,
  type StorageProvider,
} from '@/lib/storage';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  assertClientAccess,
  assertHasRole,
  assertSessionReady,
} from '@/modules/identity-access/guards';
import type { AuthContext, Role } from '@/modules/identity-access/types';
import type { WorkSummaryMetrics } from './contracts';
import type {
  ClientFileRecord,
  ClientWorkPortalView,
  FileFolder,
  FileVisibility,
  ProjectRecord,
  ProjectStatus,
  WorkCommentRecord,
  WorkCommentType,
  WorkContentType,
  WorkItemRecord,
  WorkStage,
} from './types';

interface UploadTokenPayload {
  clientId: string;
  projectId: string | null;
  workItemId: string | null;
  folder: FileFolder;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  visibility: FileVisibility;
  storageKey: string;
  uploadedBy: string;
  exp: number;
}

const IN_PROGRESS_STAGES = new Set<WorkStage>([
  'brief_received',
  'shoot_planned',
  'shot',
  'editing',
  'review',
  'changes',
]);

const REVIEW_STAGES = new Set<WorkStage>(['review', 'changes']);
const COMPLETED_DELIVERY_STAGES = new Set<WorkStage>(['delivered', 'published']);

let testEphemeralUploadSecret: Buffer | null = null;

function getUploadTokenSecret(): Buffer {
  const configured = process.env.AUTH_SECRET?.trim();
  if (configured && configured.length >= 32) {
    return Buffer.from(configured, 'utf8');
  }
  if (process.env.NODE_ENV === 'test') {
    if (!testEphemeralUploadSecret) {
      testEphemeralUploadSecret = crypto.randomBytes(32);
    }
    return testEphemeralUploadSecret;
  }
  return Buffer.from(getAuthSecret(), 'utf8');
}

function signUploadToken(payload: UploadTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getUploadTokenSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyUploadToken(ctx: AuthContext, rawToken: string): UploadTokenPayload {
  const parts = rawToken.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new AppError(400, 'BAD_REQUEST', 'Malformed upload token');
  }
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getUploadTokenSecret())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    throw new AppError(403, 'FORBIDDEN', 'Invalid upload token signature');
  }

  let parsed: UploadTokenPayload;
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as UploadTokenPayload;
  } catch {
    throw new AppError(400, 'BAD_REQUEST', 'Corrupted upload token');
  }

  if (!parsed || typeof parsed.exp !== 'number' || parsed.exp <= Date.now()) {
    throw new AppError(400, 'BAD_REQUEST', 'Upload link has expired; please retry');
  }
  if (parsed.uploadedBy !== ctx.userId) {
    throw new AppError(403, 'FORBIDDEN', 'Upload token does not belong to current user');
  }

  return parsed;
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

async function assertAdminWithClientAccess(
  db: DbExecutor,
  ctx: AuthContext,
  targetClientId: string,
): Promise<void> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClientAccess(db, ctx, targetClientId);
}

async function resolveFilterClientIds(
  db: DbExecutor,
  ctx: AuthContext,
  requestedClientId?: string,
): Promise<string[] | null> {
  assertSessionReady(ctx);

  if (requestedClientId) {
    await assertScopedClientAccess(db, ctx, requestedClientId);
    return [requestedClientId];
  }

  if (ctx.role === 'super_admin') {
    return null;
  }

  if (ctx.role === 'client') {
    if (!ctx.clientId) {
      throw new AppError(403, 'FORBIDDEN', 'Client account is not linked to a client profile');
    }
    return [ctx.clientId];
  }

  return listAssignedClientIds(db, ctx.userId);
}

async function loadUserNamesMap(
  db: DbExecutor,
  userIds: (string | null | undefined)[],
): Promise<Map<string, { name: string; role: Role }>> {
  const unique = Array.from(new Set(userIds.filter((id): id is string => Boolean(id))));
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(inArray(users.id, unique));

  return new Map(rows.map((r) => [r.id, { name: r.name, role: r.role }]));
}

async function loadClientNamesMap(
  db: DbExecutor,
  clientIds: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unique = Array.from(new Set(clientIds.filter((id): id is string => Boolean(id))));
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ id: clients.id, businessName: clients.businessName })
    .from(clients)
    .where(inArray(clients.id, unique));

  return new Map(rows.map((r) => [r.id, r.businessName]));
}

async function loadProjectNamesMap(
  db: DbExecutor,
  projectIds: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const unique = Array.from(new Set(projectIds.filter((id): id is string => Boolean(id))));
  if (unique.length === 0) return new Map();

  const rows = await db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(inArray(projects.id, unique));

  return new Map(rows.map((r) => [r.id, r.name]));
}

async function hydrateProjects(
  db: DbExecutor,
  rows: (typeof projects.$inferSelect)[],
): Promise<ProjectRecord[]> {
  if (rows.length === 0) return [];
  const clientNames = await loadClientNamesMap(
    db,
    rows.map((r) => r.clientId),
  );
  return rows.map((row) => ({
    id: row.id,
    clientId: row.clientId,
    clientName: clientNames.get(row.clientId) ?? 'Client',
    contractId: row.contractId,
    name: row.name,
    description: row.description,
    startDate: row.startDate,
    dueDate: row.dueDate,
    status: row.status,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

async function hydrateWorkItems(
  db: DbExecutor,
  rows: (typeof workItems.$inferSelect)[],
): Promise<WorkItemRecord[]> {
  if (rows.length === 0) return [];
  const [clientNames, projectNames, userNames] = await Promise.all([
    loadClientNamesMap(
      db,
      rows.map((r) => r.clientId),
    ),
    loadProjectNamesMap(
      db,
      rows.map((r) => r.projectId),
    ),
    loadUserNamesMap(
      db,
      rows.flatMap((r) => [r.assignedUserId, r.approvedByUserId]),
    ),
  ]);

  return rows.map((row) => ({
    id: row.id,
    projectId: row.projectId,
    projectName: projectNames.get(row.projectId) ?? 'Project',
    clientId: row.clientId,
    clientName: clientNames.get(row.clientId) ?? 'Client',
    deliverableId: row.deliverableId,
    title: row.title,
    platform: row.platform,
    contentType: row.contentType,
    stage: row.stage,
    plannedShootDate: row.plannedShootDate,
    draftReviewDate: row.draftReviewDate,
    dueDate: row.dueDate,
    publishDate: row.publishDate,
    assignedUserId: row.assignedUserId,
    assignedUserName: row.assignedUserId ? (userNames.get(row.assignedUserId)?.name ?? null) : null,
    revisionCount: row.revisionCount,
    approvedByUserId: row.approvedByUserId,
    approvedByName: row.approvedByUserId
      ? (userNames.get(row.approvedByUserId)?.name ?? null)
      : null,
    approvedAt: row.approvedAt,
    externalPreviewUrl: row.externalPreviewUrl,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  }));
}

async function hydrateComments(
  db: DbExecutor,
  rows: (typeof workComments.$inferSelect)[],
): Promise<WorkCommentRecord[]> {
  if (rows.length === 0) return [];
  const userNames = await loadUserNamesMap(
    db,
    rows.map((r) => r.authorUserId),
  );
  return rows.map((row) => {
    const author = userNames.get(row.authorUserId);
    return {
      id: row.id,
      workItemId: row.workItemId,
      clientId: row.clientId,
      authorUserId: row.authorUserId,
      authorName: author?.name ?? 'User',
      authorRole: author?.role ?? 'employee',
      commentType: row.commentType,
      body: row.body,
      createdAt: row.createdAt,
    };
  });
}

async function hydrateFiles(
  db: DbExecutor,
  rows: (typeof files.$inferSelect)[],
): Promise<ClientFileRecord[]> {
  if (rows.length === 0) return [];
  const [clientNames, userNames] = await Promise.all([
    loadClientNamesMap(
      db,
      rows.map((r) => r.clientId),
    ),
    loadUserNamesMap(
      db,
      rows.map((r) => r.uploadedBy),
    ),
  ]);
  return rows.map((row) => ({
    id: row.id,
    clientId: row.clientId,
    clientName: clientNames.get(row.clientId) ?? 'Client',
    projectId: row.projectId,
    workItemId: row.workItemId,
    folder: row.folder,
    filename: row.filename,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    storageKey: row.storageKey,
    visibility: row.visibility,
    uploadedBy: row.uploadedBy,
    uploadedByName: userNames.get(row.uploadedBy)?.name ?? 'Admin',
    createdAt: row.createdAt,
  }));
}

function formatIstMonthFromDate(dt: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).format(dt);
}

export async function listAssignableStaff(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<{ id: string; name: string; username: string; role: Role }[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      role: users.role,
    })
    .from(users)
    .where(and(eq(users.status, 'active'), inArray(users.role, ['super_admin', 'admin_manager', 'employee'])));
  return rows.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listProjects(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string; status?: ProjectStatus },
): Promise<ProjectRecord[]> {
  const clientIds = await resolveFilterClientIds(db, ctx, filter?.clientId);
  if (clientIds && clientIds.length === 0) {
    return [];
  }

  const conditions = [];
  if (clientIds) {
    conditions.push(inArray(projects.clientId, clientIds));
  }
  if (filter?.status) {
    conditions.push(eq(projects.status, filter.status));
  }

  const rows = await db
    .select()
    .from(projects)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(projects.createdAt));

  return hydrateProjects(db, rows);
}

export async function createProject(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    contractId?: string | null;
    name: string;
    description?: string | null;
    startDate: string;
    dueDate?: string | null;
    status?: ProjectStatus;
  },
): Promise<ProjectRecord> {
  await assertAdminWithClientAccess(db, ctx, input.clientId);

  const [clientRow] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  if (input.contractId) {
    const [contract] = await db
      .select({ id: clientContracts.id, clientId: clientContracts.clientId })
      .from(clientContracts)
      .where(eq(clientContracts.id, input.contractId))
      .limit(1);
    if (!contract || contract.clientId !== input.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Contract does not belong to this client');
    }
  }

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(projects)
      .values({
        clientId: input.clientId,
        contractId: input.contractId ?? null,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        startDate: input.startDate,
        dueDate: input.dueDate ?? null,
        status: input.status ?? 'active',
        createdBy: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'project.created',
      entityType: 'project',
      entityId: row.id,
      afterJson: {
        clientId: row.clientId,
        contractId: row.contractId,
        name: row.name,
        status: row.status,
      },
    });

    return row;
  });

  const [hydrated] = await hydrateProjects(db, [inserted]);
  return hydrated;
}

export async function updateProject(
  db: AppDatabase,
  ctx: AuthContext,
  projectId: string,
  patch: {
    name?: string;
    description?: string | null;
    startDate?: string;
    dueDate?: string | null;
    status?: ProjectStatus;
  },
): Promise<ProjectRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Project not found');
  }
  await assertScopedClientAccess(db, ctx, existing.clientId);

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(projects)
      .set({
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        description:
          patch.description !== undefined ? patch.description?.trim() || null : existing.description,
        startDate: patch.startDate ?? existing.startDate,
        dueDate: patch.dueDate !== undefined ? patch.dueDate : existing.dueDate,
        status: patch.status ?? existing.status,
        updatedAt: new Date(),
      })
      .where(eq(projects.id, projectId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'project.updated',
      entityType: 'project',
      entityId: row.id,
      beforeJson: { name: existing.name, status: existing.status, dueDate: existing.dueDate },
      afterJson: { name: row.name, status: row.status, dueDate: row.dueDate },
    });

    return row;
  });

  const [hydrated] = await hydrateProjects(db, [updated]);
  return hydrated;
}

export async function listWorkItems(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string; projectId?: string; stage?: WorkStage },
): Promise<WorkItemRecord[]> {
  const clientIds = await resolveFilterClientIds(db, ctx, filter?.clientId);
  if (clientIds && clientIds.length === 0) {
    return [];
  }

  const conditions = [];
  if (clientIds) {
    conditions.push(inArray(workItems.clientId, clientIds));
  }
  if (filter?.projectId) {
    conditions.push(eq(workItems.projectId, filter.projectId));
  }
  if (filter?.stage) {
    conditions.push(eq(workItems.stage, filter.stage));
  }

  const rows = await db
    .select()
    .from(workItems)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(workItems.updatedAt));

  return hydrateWorkItems(db, rows);
}

export async function createWorkItem(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    projectId: string;
    deliverableId?: string | null;
    title: string;
    platform?: string | null;
    contentType?: WorkContentType;
    stage?: WorkStage;
    plannedShootDate?: string | null;
    draftReviewDate?: string | null;
    dueDate?: string | null;
    publishDate?: string | null;
    assignedUserId?: string | null;
    externalPreviewUrl?: string | null;
  },
): Promise<WorkItemRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, input.projectId))
    .limit(1);
  if (!project) {
    throw new AppError(404, 'NOT_FOUND', 'Project not found');
  }
  await assertScopedClientAccess(db, ctx, project.clientId);

  if (input.deliverableId) {
    const [del] = await db
      .select({ id: deliverables.id, clientId: deliverables.clientId })
      .from(deliverables)
      .where(eq(deliverables.id, input.deliverableId))
      .limit(1);
    if (!del || del.clientId !== project.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Deliverable does not belong to this client');
    }
  }

  if (input.assignedUserId) {
    const [assignee] = await db
      .select({ id: users.id, role: users.role, status: users.status })
      .from(users)
      .where(eq(users.id, input.assignedUserId))
      .limit(1);
    if (!assignee || assignee.status !== 'active' || assignee.role === 'client') {
      throw new AppError(422, 'VALIDATION_ERROR', 'Assignee must be an active agency staff member');
    }
  }

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(workItems)
      .values({
        projectId: project.id,
        clientId: project.clientId,
        deliverableId: input.deliverableId ?? null,
        title: input.title.trim(),
        platform: input.platform?.trim() || null,
        contentType: input.contentType ?? 'reel',
        stage: input.stage ?? 'brief_received',
        plannedShootDate: input.plannedShootDate ?? null,
        draftReviewDate: input.draftReviewDate ?? null,
        dueDate: input.dueDate ?? null,
        publishDate: input.publishDate ?? null,
        assignedUserId: input.assignedUserId ?? null,
        externalPreviewUrl: input.externalPreviewUrl ?? null,
        createdBy: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'work_item.created',
      entityType: 'work_item',
      entityId: row.id,
      afterJson: {
        clientId: row.clientId,
        projectId: row.projectId,
        title: row.title,
        stage: row.stage,
        assignedUserId: row.assignedUserId,
      },
    });

    return row;
  });

  const [hydrated] = await hydrateWorkItems(db, [inserted]);
  return hydrated;
}

export async function updateWorkItem(
  db: AppDatabase,
  ctx: AuthContext,
  workItemId: string,
  patch: {
    deliverableId?: string | null;
    title?: string;
    platform?: string | null;
    contentType?: WorkContentType;
    stage?: WorkStage;
    plannedShootDate?: string | null;
    draftReviewDate?: string | null;
    dueDate?: string | null;
    publishDate?: string | null;
    assignedUserId?: string | null;
    externalPreviewUrl?: string | null;
  },
): Promise<WorkItemRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee']);

  const [existing] = await db
    .select()
    .from(workItems)
    .where(eq(workItems.id, workItemId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Work item not found');
  }
  await assertScopedClientAccess(db, ctx, existing.clientId);

  if (ctx.role === 'employee') {
    const hasRestrictedPatch =
      patch.title !== undefined ||
      patch.deliverableId !== undefined ||
      patch.assignedUserId !== undefined ||
      patch.platform !== undefined ||
      patch.contentType !== undefined ||
      patch.plannedShootDate !== undefined ||
      patch.draftReviewDate !== undefined ||
      patch.dueDate !== undefined ||
      patch.publishDate !== undefined ||
      patch.externalPreviewUrl !== undefined;

    if (hasRestrictedPatch) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Employees can only update work stages on assigned items',
      );
    }
    if (patch.stage === 'published' || existing.stage === 'published') {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Only Owner or Admin/Manager can mark or modify Published items',
      );
    }
  }

  if (patch.deliverableId) {
    const [del] = await db
      .select({ id: deliverables.id, clientId: deliverables.clientId })
      .from(deliverables)
      .where(eq(deliverables.id, patch.deliverableId))
      .limit(1);
    if (!del || del.clientId !== existing.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Deliverable does not belong to this client');
    }
  }

  if (patch.assignedUserId) {
    const [assignee] = await db
      .select({ id: users.id, role: users.role, status: users.status })
      .from(users)
      .where(eq(users.id, patch.assignedUserId))
      .limit(1);
    if (!assignee || assignee.status !== 'active' || assignee.role === 'client') {
      throw new AppError(422, 'VALIDATION_ERROR', 'Assignee must be an active agency staff member');
    }
  }

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(workItems)
      .set({
        deliverableId:
          patch.deliverableId !== undefined ? patch.deliverableId : existing.deliverableId,
        title: patch.title !== undefined ? patch.title.trim() : existing.title,
        platform: patch.platform !== undefined ? patch.platform?.trim() || null : existing.platform,
        contentType: patch.contentType ?? existing.contentType,
        stage: patch.stage ?? existing.stage,
        plannedShootDate:
          patch.plannedShootDate !== undefined ? patch.plannedShootDate : existing.plannedShootDate,
        draftReviewDate:
          patch.draftReviewDate !== undefined ? patch.draftReviewDate : existing.draftReviewDate,
        dueDate: patch.dueDate !== undefined ? patch.dueDate : existing.dueDate,
        publishDate: patch.publishDate !== undefined ? patch.publishDate : existing.publishDate,
        assignedUserId:
          patch.assignedUserId !== undefined ? patch.assignedUserId : existing.assignedUserId,
        externalPreviewUrl:
          patch.externalPreviewUrl !== undefined
            ? patch.externalPreviewUrl
            : existing.externalPreviewUrl,
        updatedAt: new Date(),
      })
      .where(eq(workItems.id, workItemId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'work_item.updated',
      entityType: 'work_item',
      entityId: row.id,
      beforeJson: {
        stage: existing.stage,
        assignedUserId: existing.assignedUserId,
        title: existing.title,
      },
      afterJson: {
        stage: row.stage,
        assignedUserId: row.assignedUserId,
        title: row.title,
      },
    });

    return row;
  });

  const [hydrated] = await hydrateWorkItems(db, [updated]);
  return hydrated;
}

export async function listWorkComments(
  db: AppDatabase,
  ctx: AuthContext,
  workItemId: string,
): Promise<WorkCommentRecord[]> {
  assertSessionReady(ctx);

  const [item] = await db
    .select({ id: workItems.id, clientId: workItems.clientId })
    .from(workItems)
    .where(eq(workItems.id, workItemId))
    .limit(1);
  if (!item) {
    throw new AppError(404, 'NOT_FOUND', 'Work item not found');
  }
  await assertScopedClientAccess(db, ctx, item.clientId);

  const rows = await db
    .select()
    .from(workComments)
    .where(eq(workComments.workItemId, workItemId))
    .orderBy(workComments.createdAt);

  return hydrateComments(db, rows);
}

export async function addWorkComment(
  db: AppDatabase,
  ctx: AuthContext,
  workItemId: string,
  input: { commentType?: WorkCommentType; body: string },
): Promise<{ comment: WorkCommentRecord; workItem: WorkItemRecord }> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee', 'client']);

  const commentType = input.commentType ?? 'note';
  if (commentType === 'approval') {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Use the client approval endpoint to record an approval',
    );
  }

  const [item] = await db
    .select()
    .from(workItems)
    .where(eq(workItems.id, workItemId))
    .limit(1);
  if (!item) {
    throw new AppError(404, 'NOT_FOUND', 'Work item not found');
  }
  await assertScopedClientAccess(db, ctx, item.clientId);

  const result = await db.transaction(async (tx) => {
    const [commentRow] = await tx
      .insert(workComments)
      .values({
        workItemId: item.id,
        clientId: item.clientId,
        authorUserId: ctx.userId,
        commentType,
        body: input.body.trim(),
      })
      .returning();

    let updatedItem = item;
    if (commentType === 'revision_request') {
      const [row] = await tx
        .update(workItems)
        .set({
          stage: 'changes',
          revisionCount: sql`${workItems.revisionCount} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(workItems.id, item.id))
        .returning();
      updatedItem = row;

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'work_item.revision_requested',
        entityType: 'work_item',
        entityId: item.id,
        beforeJson: { stage: item.stage, revisionCount: item.revisionCount },
        afterJson: { stage: row.stage, revisionCount: row.revisionCount, commentId: commentRow.id },
      });
    } else {
      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'work_comment.added',
        entityType: 'work_item',
        entityId: item.id,
        afterJson: { commentId: commentRow.id, commentType },
      });
    }

    return { commentRow, updatedItem };
  });

  const [[hydratedComment], [hydratedItem]] = await Promise.all([
    hydrateComments(db, [result.commentRow]),
    hydrateWorkItems(db, [result.updatedItem]),
  ]);

  return { comment: hydratedComment, workItem: hydratedItem };
}

export async function clientApproveWorkItem(
  db: AppDatabase,
  ctx: AuthContext,
  workItemId: string,
  note?: string | null,
): Promise<WorkItemRecord> {
  assertHasRole(ctx, ['client']);

  const [item] = await db
    .select()
    .from(workItems)
    .where(eq(workItems.id, workItemId))
    .limit(1);
  if (!item) {
    throw new AppError(404, 'NOT_FOUND', 'Work item not found');
  }
  assertClientAccess(ctx, item.clientId);

  const now = new Date();
  const approvalNote = note?.trim() || 'Client approved this deliverable.';

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(workItems)
      .set({
        stage: 'approved',
        approvedByUserId: ctx.userId,
        approvedAt: now,
        updatedAt: now,
      })
      .where(eq(workItems.id, workItemId))
      .returning();

    await tx.insert(workComments).values({
      workItemId: item.id,
      clientId: item.clientId,
      authorUserId: ctx.userId,
      commentType: 'approval',
      body: approvalNote,
    });

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'work_item.client_approved',
      entityType: 'work_item',
      entityId: row.id,
      beforeJson: { stage: item.stage },
      afterJson: {
        stage: row.stage,
        approvedByUserId: row.approvedByUserId,
        approvedAt: now.toISOString(),
      },
    });

    return row;
  });

  const [hydrated] = await hydrateWorkItems(db, [updated]);
  return hydrated;
}

export async function presignFileUpload(
  db: AppDatabase,
  ctx: AuthContext,
  storage: StorageProvider,
  input: {
    clientId: string;
    projectId?: string | null;
    workItemId?: string | null;
    folder: FileFolder;
    filename: string;
    mimeType: string;
    sizeBytes: number;
    visibility?: FileVisibility;
  },
): Promise<{
  uploadMode: 'b2_presigned' | 'local';
  uploadUrl: string;
  storageKey: string;
  uploadToken: string;
  expiresInSeconds: number;
}> {
  await assertAdminWithClientAccess(db, ctx, input.clientId);

  const [clientRow] = await db
    .select({ id: clients.id })
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  let resolvedProjectId = input.projectId ?? null;
  if (resolvedProjectId) {
    const [project] = await db
      .select({ id: projects.id, clientId: projects.clientId })
      .from(projects)
      .where(eq(projects.id, resolvedProjectId))
      .limit(1);
    if (!project || project.clientId !== input.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Project does not belong to this client');
    }
  }

  const resolvedWorkItemId = input.workItemId ?? null;
  if (resolvedWorkItemId) {
    const [item] = await db
      .select({ id: workItems.id, clientId: workItems.clientId, projectId: workItems.projectId })
      .from(workItems)
      .where(eq(workItems.id, resolvedWorkItemId))
      .limit(1);
    if (!item || item.clientId !== input.clientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Work item does not belong to this client');
    }
    if (resolvedProjectId && item.projectId !== resolvedProjectId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Work item does not belong to the selected project');
    }
    resolvedProjectId = resolvedProjectId ?? item.projectId;
  }

  const validatedMeta = validateClientAssetMetadata({
    filename: input.filename,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
    storageKind: storage.kind,
  });

  const storageKey = buildSafeObjectKey(input.folder, input.clientId, validatedMeta.filename);
  const expiresInSeconds = 300;
  const uploadToken = signUploadToken({
    clientId: input.clientId,
    projectId: resolvedProjectId,
    workItemId: resolvedWorkItemId,
    folder: input.folder,
    filename: validatedMeta.filename,
    mimeType: validatedMeta.mimeType,
    sizeBytes: validatedMeta.sizeBytes,
    visibility: input.visibility ?? 'client_visible',
    storageKey,
    uploadedBy: ctx.userId,
    exp: Date.now() + expiresInSeconds * 1000,
  });

  const signedUrl = await storage.getSignedUploadUrl({
    key: storageKey,
    contentType: validatedMeta.mimeType,
    expiresSeconds: expiresInSeconds,
  });

  return {
    uploadMode: signedUrl ? 'b2_presigned' : 'local',
    uploadUrl: signedUrl ?? '/api/files/local-upload',
    storageKey,
    uploadToken,
    expiresInSeconds,
  };
}

export async function uploadLocalAssetWithToken(
  db: AppDatabase,
  ctx: AuthContext,
  storage: StorageProvider,
  rawToken: string,
  fileBuffer: Buffer,
  declaredMimeType?: string,
): Promise<{ storageKey: string; sizeBytes: number }> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  const token = verifyUploadToken(ctx, rawToken);
  await assertScopedClientAccess(db, ctx, token.clientId);

  if (fileBuffer.length > MAX_GENERAL_ASSET_BYTES) {
    throw new AppError(422, 'VALIDATION_ERROR', 'File exceeds the 50 MB local upload limit');
  }
  if (fileBuffer.length !== token.sizeBytes) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Uploaded byte size does not match presigned size');
  }
  if (
    declaredMimeType &&
    declaredMimeType.trim() !== '' &&
    declaredMimeType.toLowerCase().trim() !== token.mimeType
  ) {
    throw new AppError(422, 'VALIDATION_ERROR', 'Uploaded MIME type does not match presigned type');
  }

  const verifiedMime = validateClientAssetUpload(fileBuffer, token.mimeType);
  await storage.putObject({
    key: token.storageKey,
    body: fileBuffer,
    contentType: verifiedMime,
  });

  return { storageKey: token.storageKey, sizeBytes: fileBuffer.length };
}

export async function completeFileUpload(
  db: AppDatabase,
  ctx: AuthContext,
  storage: StorageProvider,
  rawToken: string,
): Promise<ClientFileRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  const token = verifyUploadToken(ctx, rawToken);
  await assertScopedClientAccess(db, ctx, token.clientId);

  const [existing] = await db
    .select({ id: files.id })
    .from(files)
    .where(eq(files.storageKey, token.storageKey))
    .limit(1);
  if (existing) {
    throw new AppError(409, 'CONFLICT', 'This file upload has already been completed');
  }

  const objectHead = await storage.headObject(token.storageKey);
  if (!objectHead || objectHead.sizeBytes <= 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      'Uploaded file was not found in storage; please upload again',
    );
  }

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(files)
      .values({
        clientId: token.clientId,
        projectId: token.projectId,
        workItemId: token.workItemId,
        folder: token.folder,
        filename: token.filename,
        mimeType: token.mimeType,
        sizeBytes: objectHead.sizeBytes,
        storageKey: token.storageKey,
        visibility: token.visibility,
        uploadedBy: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'file.uploaded',
      entityType: 'file',
      entityId: row.id,
      afterJson: {
        clientId: row.clientId,
        folder: row.folder,
        filename: row.filename,
        sizeBytes: row.sizeBytes,
        visibility: row.visibility,
      },
    });

    return row;
  });

  const [hydrated] = await hydrateFiles(db, [inserted]);
  return hydrated;
}

export async function listFiles(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string; folder?: FileFolder; projectId?: string; workItemId?: string },
): Promise<ClientFileRecord[]> {
  const clientIds = await resolveFilterClientIds(db, ctx, filter?.clientId);
  if (clientIds && clientIds.length === 0) {
    return [];
  }

  const conditions = [];
  if (clientIds) {
    conditions.push(inArray(files.clientId, clientIds));
  }
  if (ctx.role === 'client') {
    conditions.push(eq(files.visibility, 'client_visible'));
  }
  if (filter?.folder) {
    conditions.push(eq(files.folder, filter.folder));
  }
  if (filter?.projectId) {
    conditions.push(eq(files.projectId, filter.projectId));
  }
  if (filter?.workItemId) {
    conditions.push(eq(files.workItemId, filter.workItemId));
  }

  const rows = await db
    .select()
    .from(files)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(files.createdAt));

  return hydrateFiles(db, rows);
}

export async function resolveFileDownload(
  db: AppDatabase,
  ctx: AuthContext,
  fileId: string,
): Promise<ClientFileRecord> {
  assertSessionReady(ctx);

  const [row] = await db.select().from(files).where(eq(files.id, fileId)).limit(1);
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'File not found');
  }

  await assertScopedClientAccess(db, ctx, row.clientId);

  if (ctx.role === 'client' && row.visibility === 'internal_only') {
    throw new AppError(403, 'FORBIDDEN', 'This file is restricted to internal staff');
  }

  const [hydrated] = await hydrateFiles(db, [row]);
  return hydrated;
}

export async function getClientWorkPortalView(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<ClientWorkPortalView> {
  assertHasRole(ctx, ['client']);
  if (!ctx.clientId) {
    throw new AppError(403, 'FORBIDDEN', 'Client account is not linked to a client profile');
  }

  const [clientRow] = await db
    .select({
      id: clients.id,
      businessName: clients.businessName,
      contactName: clients.contactName,
    })
    .from(clients)
    .where(eq(clients.id, ctx.clientId))
    .limit(1);

  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client profile not found');
  }

  const [projectList, itemList, commentRows, fileList] = await Promise.all([
    listProjects(db, ctx),
    listWorkItems(db, ctx),
    db
      .select()
      .from(workComments)
      .where(eq(workComments.clientId, ctx.clientId))
      .orderBy(workComments.createdAt),
    listFiles(db, ctx),
  ]);

  const comments = await hydrateComments(db, commentRows);

  return {
    client: clientRow,
    projects: projectList,
    workItems: itemList,
    comments,
    files: fileList,
  };
}

export async function getWorkSummary(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<WorkSummaryMetrics> {
  const clientIds = await resolveFilterClientIds(db, ctx);
  if (clientIds && clientIds.length === 0) {
    return {
      activeProjectsCount: 0,
      pendingClientReviewCount: 0,
      inProgressWorkItemsCount: 0,
      deliveredThisMonthCount: 0,
    };
  }

  const [projectRows, itemRows] = await Promise.all([
    db
      .select({ status: projects.status })
      .from(projects)
      .where(clientIds ? inArray(projects.clientId, clientIds) : undefined),
    db
      .select({ stage: workItems.stage, updatedAt: workItems.updatedAt })
      .from(workItems)
      .where(clientIds ? inArray(workItems.clientId, clientIds) : undefined),
  ]);

  const currentIstMonth = getIstTodayIso().slice(0, 7);

  let activeProjectsCount = 0;
  for (const p of projectRows) {
    if (p.status === 'active') activeProjectsCount++;
  }

  let pendingClientReviewCount = 0;
  let inProgressWorkItemsCount = 0;
  let deliveredThisMonthCount = 0;

  for (const item of itemRows) {
    if (REVIEW_STAGES.has(item.stage)) pendingClientReviewCount++;
    if (IN_PROGRESS_STAGES.has(item.stage)) inProgressWorkItemsCount++;
    if (
      COMPLETED_DELIVERY_STAGES.has(item.stage) &&
      formatIstMonthFromDate(item.updatedAt) === currentIstMonth
    ) {
      deliveredThisMonthCount++;
    }
  }

  return {
    activeProjectsCount,
    pendingClientReviewCount,
    inProgressWorkItemsCount,
    deliveredThisMonthCount,
  };
}
