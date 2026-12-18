import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  clients,
  notifications,
  supportTicketReplies,
  supportTickets,
  userClientAssignments,
  users,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { getClientBillingOverview, listInvoices } from '@/modules/billing-payments/service';
import {
  getClientPackageView,
  listAssignedClientIds,
  listContracts,
} from '@/modules/clients-packages/service';
import { getCrmSummary } from '@/modules/crm-leads/service';
import { listExpenses } from '@/modules/expenses-ledger/service';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  assertClientAccess,
  assertHasRole,
  assertSessionReady,
} from '@/modules/identity-access/guards';
import type { AuthContext, Role } from '@/modules/identity-access/types';
import { getOperationsSummary } from '@/modules/operations-shoots/service';
import { getWorkSummary } from '@/modules/work-storage/service';
import type {
  NotificationFeedView,
  NotificationItemView,
  SupportCategory,
  SupportPriority,
  SupportReplyRecord,
  SupportStatus,
  SupportTicketRecord,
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

async function hydrateTickets(
  db: DbExecutor,
  rows: (typeof supportTickets.$inferSelect)[],
): Promise<SupportTicketRecord[]> {
  if (rows.length === 0) return [];
  const clientIds = Array.from(new Set(rows.map((r) => r.clientId)));
  const userIds = Array.from(
    new Set(
      rows
        .flatMap((r) => [r.createdByUserId, r.assignedToUserId ?? ''])
        .filter(Boolean),
    ),
  );

  const [clientRows, userRows] = await Promise.all([
    db
      .select({ id: clients.id, businessName: clients.businessName })
      .from(clients)
      .where(inArray(clients.id, clientIds)),
    userIds.length > 0
      ? db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, userIds))
      : Promise.resolve([]),
  ]);

  const clientMap = new Map(clientRows.map((c) => [c.id, c.businessName]));
  const userMap = new Map(userRows.map((u) => [u.id, u.name]));

  return rows.map((row) => ({
    ...row,
    clientName: clientMap.get(row.clientId) ?? 'Client',
    createdByName: userMap.get(row.createdByUserId) ?? 'User',
    assignedToName: row.assignedToUserId ? (userMap.get(row.assignedToUserId) ?? null) : null,
  }));
}

async function notifyClientUsers(
  executor: DbExecutor,
  clientId: string,
  entry: { type: string; title: string; body: string },
): Promise<void> {
  const clientUsers = await executor
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.clientId, clientId), eq(users.role, 'client'), eq(users.status, 'active')));

  if (clientUsers.length === 0) return;

  await executor.insert(notifications).values(
    clientUsers.map((u) => ({
      userId: u.id,
      type: entry.type,
      title: entry.title,
      body: entry.body,
    })),
  );
}

async function notifyClientAccountManagers(
  executor: DbExecutor,
  clientId: string,
  entry: { type: string; title: string; body: string },
): Promise<void> {
  const [owners, assigned] = await Promise.all([
    executor
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.role, 'super_admin'), eq(users.status, 'active'))),
    executor
      .select({ id: users.id })
      .from(userClientAssignments)
      .innerJoin(users, eq(userClientAssignments.userId, users.id))
      .where(
        and(
          eq(userClientAssignments.clientId, clientId),
          eq(users.role, 'admin_manager'),
          eq(users.status, 'active'),
        ),
      ),
  ]);

  const targetIds = Array.from(new Set([...owners, ...assigned].map((u) => u.id)));
  if (targetIds.length === 0) return;

  await executor.insert(notifications).values(
    targetIds.map((userId) => ({
      userId,
      type: entry.type,
      title: entry.title,
      body: entry.body,
    })),
  );
}

export async function listSupportTickets(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { clientId?: string; status?: SupportStatus },
): Promise<SupportTicketRecord[]> {
  assertSessionReady(ctx);

  if (filter?.clientId) {
    await assertScopedClientAccess(db, ctx, filter.clientId);
  }

  const conditions = [];
  if (filter?.clientId) {
    conditions.push(eq(supportTickets.clientId, filter.clientId));
  } else if (ctx.role === 'client') {
    if (!ctx.clientId) {
      throw new AppError(403, 'FORBIDDEN', 'Client account is not bound to a client record');
    }
    conditions.push(eq(supportTickets.clientId, ctx.clientId));
  } else if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(supportTickets.clientId, assigned));
  }

  if (filter?.status) {
    conditions.push(eq(supportTickets.status, filter.status));
  }

  const rows = await db
    .select()
    .from(supportTickets)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(supportTickets.updatedAt));

  return hydrateTickets(db, rows);
}

export async function getSupportTicketById(
  db: AppDatabase,
  ctx: AuthContext,
  ticketId: string,
): Promise<SupportTicketRecord> {
  assertSessionReady(ctx);

  const [row] = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.id, ticketId))
    .limit(1);
  if (!row) {
    throw new AppError(404, 'NOT_FOUND', 'Support ticket not found');
  }
  await assertScopedClientAccess(db, ctx, row.clientId);
  const [hydrated] = await hydrateTickets(db, [row]);
  return hydrated;
}

export async function resolveScopedSupportClientId(
  db: AppDatabase,
  ctx: AuthContext,
  requestedClientId?: string | null,
): Promise<string> {
  assertHasRole(ctx, ['client', 'super_admin', 'admin_manager']);

  let targetClientId = requestedClientId ?? null;
  if (ctx.role === 'client') {
    if (!ctx.clientId) {
      throw new AppError(403, 'FORBIDDEN', 'Client account is not bound to a client record');
    }
    if (targetClientId && targetClientId !== ctx.clientId) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot open support ticket for another client');
    }
    targetClientId = ctx.clientId;
  } else {
    if (!targetClientId) {
      throw new AppError(422, 'VALIDATION_ERROR', 'Client is required');
    }
    await assertScopedClientAccess(db, ctx, targetClientId);
  }
  return targetClientId;
}

export async function createSupportTicket(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId?: string | null;
    category?: SupportCategory;
    priority?: SupportPriority;
    subject: string;
    description: string;
    attachmentStorageKey?: string | null;
    attachmentFilename?: string | null;
    attachmentMimeType?: string | null;
  },
): Promise<SupportTicketRecord> {
  const targetClientId = await resolveScopedSupportClientId(db, ctx, input.clientId);

  const [clientRow] = await db
    .select({ id: clients.id, businessName: clients.businessName })
    .from(clients)
    .where(eq(clients.id, targetClientId))
    .limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  if (
    input.attachmentStorageKey &&
    !input.attachmentStorageKey.startsWith(`support-attachments/${targetClientId}/`)
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Attachment does not belong to this client');
  }

  const inserted = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(supportTickets)
      .values({
        clientId: targetClientId,
        createdByUserId: ctx.userId,
        category: input.category ?? 'general',
        priority: input.priority ?? 'medium',
        status: 'open',
        subject: input.subject.trim(),
        description: input.description.trim(),
        attachmentStorageKey: input.attachmentStorageKey ?? null,
        attachmentFilename: input.attachmentFilename ?? null,
        attachmentMimeType: input.attachmentMimeType ?? null,
      })
      .returning();

    if (ctx.role === 'client') {
      await notifyClientAccountManagers(tx, targetClientId, {
        type: 'support_ticket',
        title: `New Support Ticket from ${clientRow.businessName}`,
        body: row.subject,
      });
    } else {
      await notifyClientUsers(tx, targetClientId, {
        type: 'support_ticket',
        title: 'Support Ticket Opened',
        body: row.subject,
      });
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'support_ticket.created',
      entityType: 'support_ticket',
      entityId: row.id,
      afterJson: {
        clientId: row.clientId,
        category: row.category,
        priority: row.priority,
        subject: row.subject,
      },
    });

    return row;
  });

  const [hydrated] = await hydrateTickets(db, [inserted]);
  return hydrated;
}

export async function updateSupportTicket(
  db: AppDatabase,
  ctx: AuthContext,
  ticketId: string,
  patch: {
    status?: SupportStatus;
    priority?: SupportPriority;
    assignedToUserId?: string | null;
  },
): Promise<SupportTicketRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.id, ticketId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Support ticket not found');
  }
  await assertScopedClientAccess(db, ctx, existing.clientId);

  if (patch.assignedToUserId) {
    const [assignee] = await db
      .select({ id: users.id, role: users.role, status: users.status })
      .from(users)
      .where(eq(users.id, patch.assignedToUserId))
      .limit(1);
    if (!assignee || assignee.status !== 'active' || assignee.role === 'client') {
      throw new AppError(422, 'VALIDATION_ERROR', 'Ticket assignee must be active agency staff');
    }
  }

  const nextStatus = patch.status ?? existing.status;
  const now = new Date();
  const resolvedAt =
    nextStatus === 'resolved' || nextStatus === 'closed'
      ? (existing.resolvedAt ?? now)
      : nextStatus === 'open' || nextStatus === 'in_progress'
        ? null
        : existing.resolvedAt;

  const updated = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(supportTickets)
      .set({
        status: nextStatus,
        priority: patch.priority ?? existing.priority,
        assignedToUserId:
          patch.assignedToUserId !== undefined ? patch.assignedToUserId : existing.assignedToUserId,
        resolvedAt,
        updatedAt: now,
      })
      .where(eq(supportTickets.id, ticketId))
      .returning();

    if (patch.status && patch.status !== existing.status) {
      await notifyClientUsers(tx, existing.clientId, {
        type: 'support_ticket',
        title: `Ticket Updated: ${row.subject}`,
        body: `Status changed to ${row.status.replace('_', ' ')}`,
      });
    }

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'support_ticket.updated',
      entityType: 'support_ticket',
      entityId: row.id,
      beforeJson: { status: existing.status, priority: existing.priority },
      afterJson: { status: row.status, priority: row.priority },
    });

    return row;
  });

  const [hydrated] = await hydrateTickets(db, [updated]);
  return hydrated;
}

export async function listTicketReplies(
  db: AppDatabase,
  ctx: AuthContext,
  ticketId: string,
): Promise<SupportReplyRecord[]> {
  const ticket = await getSupportTicketById(db, ctx, ticketId);

  const conditions = [eq(supportTicketReplies.ticketId, ticket.id)];
  if (ctx.role === 'client') {
    conditions.push(eq(supportTicketReplies.isInternalNote, false));
  }

  const rows = await db
    .select()
    .from(supportTicketReplies)
    .where(and(...conditions))
    .orderBy(asc(supportTicketReplies.createdAt));

  if (rows.length === 0) return [];
  const authorIds = Array.from(new Set(rows.map((r) => r.authorUserId)));
  const authorRows = await db
    .select({ id: users.id, name: users.name, role: users.role })
    .from(users)
    .where(inArray(users.id, authorIds));
  const authorMap = new Map(authorRows.map((a) => [a.id, a]));

  return rows.map((row) => {
    const author = authorMap.get(row.authorUserId);
    return {
      ...row,
      authorName: author?.name ?? 'User',
      authorRole: (author?.role ?? 'employee') as Role,
    };
  });
}

export async function addTicketReply(
  db: AppDatabase,
  ctx: AuthContext,
  ticketId: string,
  input: { isInternalNote?: boolean; body: string },
): Promise<SupportReplyRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager', 'employee', 'client']);

  const ticket = await getSupportTicketById(db, ctx, ticketId);
  const isInternalNote = Boolean(input.isInternalNote);
  if (ctx.role === 'client' && isInternalNote) {
    throw new AppError(403, 'FORBIDDEN', 'Clients cannot post internal staff notes');
  }

  const now = new Date();
  const row = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(supportTicketReplies)
      .values({
        ticketId: ticket.id,
        clientId: ticket.clientId,
        authorUserId: ctx.userId,
        isInternalNote,
        body: input.body.trim(),
      })
      .returning();

    let nextStatus = ticket.status;
    if (ctx.role === 'client') {
      if (ticket.status === 'waiting_on_client' || ticket.status === 'resolved') {
        nextStatus = 'in_progress';
      }
      await notifyClientAccountManagers(tx, ticket.clientId, {
        type: 'support_ticket',
        title: `Client Reply: ${ticket.subject}`,
        body: inserted.body.slice(0, 140),
      });
    } else if (!isInternalNote) {
      if (ticket.status === 'open') {
        nextStatus = 'waiting_on_client';
      }
      await notifyClientUsers(tx, ticket.clientId, {
        type: 'support_ticket',
        title: `Agency Reply: ${ticket.subject}`,
        body: inserted.body.slice(0, 140),
      });
    }

    await tx
      .update(supportTickets)
      .set({
        status: nextStatus,
        resolvedAt: nextStatus === 'in_progress' ? null : ticket.resolvedAt,
        updatedAt: now,
      })
      .where(eq(supportTickets.id, ticket.id));

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: isInternalNote ? 'support_ticket.internal_note' : 'support_ticket.replied',
      entityType: 'support_ticket',
      entityId: ticket.id,
      afterJson: { replyId: inserted.id, isInternalNote },
    });

    return inserted;
  });

  return {
    ...row,
    authorName: ctx.name,
    authorRole: ctx.role,
  };
}

function resolveNotificationHref(type: string, role: Role): string {
  if (role === 'client') {
    if (type.includes('payment') || type.includes('invoice') || type.includes('credit')) {
      return '/my-payments';
    }
    if (type.includes('support')) return '/my-support';
    if (type.includes('work') || type.includes('shoot')) return '/my-work';
    if (type.includes('package')) return '/my-package';
    return '/dashboard';
  }
  if (type.includes('support')) return '/support';
  if (type.includes('lead')) return '/admin/leads';
  if (type.includes('task') || type.includes('shoot')) return '/operations';
  return '/dashboard';
}

export async function getNotificationFeed(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<NotificationFeedView> {
  assertSessionReady(ctx);

  const persistedRows = await db
    .select()
    .from(notifications)
    .where(eq(notifications.userId, ctx.userId))
    .orderBy(desc(notifications.createdAt))
    .limit(20);

  const liveAlerts: NotificationItemView[] = [];
  const now = new Date();

  if (ctx.role === 'client' && ctx.clientId) {
    const [pkgView, billingView, workSummary, opsSummary] = await Promise.all([
      getClientPackageView(db, ctx),
      getClientBillingOverview(db, ctx, ctx.clientId),
      getWorkSummary(db, ctx),
      getOperationsSummary(db, ctx),
    ]);

    if (
      pkgView.activeContract &&
      (pkgView.activeContract.displayStatus === 'Expiring Soon' ||
        pkgView.activeContract.displayStatus === 'Expired')
    ) {
      liveAlerts.push({
        id: 'alert-package-expiry',
        source: 'live_alert',
        type: 'package_expiring',
        title: `Package ${pkgView.activeContract.displayStatus}: ${pkgView.activeContract.packageName}`,
        body: `Ends on ${pkgView.activeContract.endDate}. Review or request renewal under My Package.`,
        href: '/my-package',
        readAt: null,
        createdAt: now,
      });
    }

    if (billingView.outstandingPaise > 0) {
      liveAlerts.push({
        id: 'alert-payment-due',
        source: 'live_alert',
        type: 'payment_due',
        title: 'Invoice Payment Due',
        body: `Outstanding balance ₹${(billingView.outstandingPaise / 100).toLocaleString('en-IN')}${
          billingView.nextDueDate ? ` (next due ${billingView.nextDueDate})` : ''
        }.`,
        href: '/my-payments',
        readAt: null,
        createdAt: now,
      });
    }

    if (workSummary.pendingClientReviewCount > 0) {
      liveAlerts.push({
        id: 'alert-work-review',
        source: 'live_alert',
        type: 'work_review_ready',
        title: `${workSummary.pendingClientReviewCount} Deliverable(s) Awaiting Review`,
        body: 'Review drafts, request changes, or approve deliverables.',
        href: '/my-work',
        readAt: null,
        createdAt: now,
      });
    }

    if (opsSummary.pendingClientConfirmShootsCount > 0) {
      liveAlerts.push({
        id: 'alert-shoot-confirm',
        source: 'live_alert',
        type: 'shoot_confirm_needed',
        title: `${opsSummary.pendingClientConfirmShootsCount} Upcoming Shoot(s) Need Confirmation`,
        body: 'Confirm your scheduled shoot date and location.',
        href: '/my-work',
        readAt: null,
        createdAt: now,
      });
    }
  } else {
    const [tickets, opsSummary] = await Promise.all([
      listSupportTickets(db, ctx),
      getOperationsSummary(db, ctx),
    ]);

    const openTicketsCount = tickets.filter(
      (t) => t.status === 'open' || t.status === 'in_progress',
    ).length;
    if (openTicketsCount > 0) {
      liveAlerts.push({
        id: 'alert-open-tickets',
        source: 'live_alert',
        type: 'open_support_tickets',
        title: `${openTicketsCount} Open Client Support Ticket(s)`,
        body: 'Check Support Desk to reply or update resolution status.',
        href: '/support',
        readAt: null,
        createdAt: now,
      });
    }

    if (opsSummary.overdueTasksCount > 0 || opsSummary.tasksDueTodayCount > 0) {
      liveAlerts.push({
        id: 'alert-ops-tasks',
        source: 'live_alert',
        type: 'tasks_overdue',
        title: `${opsSummary.overdueTasksCount} Overdue • ${opsSummary.tasksDueTodayCount} Due Today`,
        body: 'Review open tasks and checklists under Tasks & Shoots.',
        href: '/operations',
        readAt: null,
        createdAt: now,
      });
    }

    if (ctx.role === 'super_admin' || ctx.role === 'admin_manager') {
      const crm = await getCrmSummary(db, ctx);
      if (crm.followUpsDueCount > 0) {
        liveAlerts.push({
          id: 'alert-crm-followups',
          source: 'live_alert',
          type: 'lead_followups_due',
          title: `${crm.followUpsDueCount} CRM Lead Follow-Up(s) Due`,
          body: 'Check Leads / CRM to follow up on active prospects.',
          href: '/admin/leads',
          readAt: null,
          createdAt: now,
        });
      }
    }

    if (ctx.role === 'super_admin') {
      const [pendingContracts, pendingInvoices, pendingExpenses] = await Promise.all([
        listContracts(db, ctx, { pendingApprovalOnly: true }),
        listInvoices(db, ctx, { pendingApprovalOnly: true }),
        listExpenses(db, ctx, { approvalStatus: 'submitted' }),
      ]);
      const totalApprovals =
        pendingContracts.length + pendingInvoices.length + pendingExpenses.length;
      if (totalApprovals > 0) {
        liveAlerts.push({
          id: 'alert-owner-approvals',
          source: 'live_alert',
          type: 'owner_approvals_pending',
          title: `${totalApprovals} Item(s) Awaiting Owner Approval`,
          body: `${pendingContracts.length} contracts • ${pendingInvoices.length} invoices • ${pendingExpenses.length} expenses.`,
          href: '/dashboard',
          readAt: null,
          createdAt: now,
        });
      }
    }
  }

  const persistedItems: NotificationItemView[] = persistedRows.map((n) => ({
    id: n.id,
    source: 'persisted',
    type: n.type,
    title: n.title,
    body: n.body,
    href: resolveNotificationHref(n.type, ctx.role),
    readAt: n.readAt,
    createdAt: n.createdAt,
  }));

  const unreadPersistedCount = persistedItems.filter((i) => i.readAt === null).length;

  return {
    unreadPersistedCount,
    liveAlertCount: liveAlerts.length,
    totalBadgeCount: unreadPersistedCount + liveAlerts.length,
    items: [...liveAlerts, ...persistedItems],
  };
}

export async function markNotificationsRead(db: AppDatabase, ctx: AuthContext): Promise<void> {
  assertSessionReady(ctx);
  await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.userId, ctx.userId), isNull(notifications.readAt)));
}
