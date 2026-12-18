import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import {
  automationRules,
  clientContracts,
  expenses,
  invoices,
  notifications,
  payments,
  workItems,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { addDaysIso, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { listLeads } from '@/modules/crm-leads/service';
import {
  formatIstDateFromTimestamp,
  getCurrentIstMonthIso,
} from '@/modules/dashboards-reports/calculations';
import { recordAuditLog } from '@/modules/identity-access/audit';
import { assertHasRole, requireOwnerApproval } from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import { generateReminderDrafts } from '@/modules/messaging-automation/service';
import { getBranchOverviewMetrics } from '@/modules/multi-branch-teams/service';
import { listShoots, listTasks } from '@/modules/operations-shoots/service';
import type {
  AutomationActionMode,
  AutomationExecutionResult,
  AutomationRuleRecord,
  AutomationRuleType,
  ExecutiveAnalyticsReport,
  MonthlyTrendPoint,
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

const DEFAULT_AUTOMATION_RULES: {
  name: string;
  ruleType: AutomationRuleType;
  daysThreshold: number;
  actionMode: AutomationActionMode;
}[] = [
  {
    name: 'Overdue Invoice Digest & Reminder Drafts',
    ruleType: 'invoice_overdue_digest',
    daysThreshold: 1,
    actionMode: 'reminder_draft_and_notification',
  },
  {
    name: 'Package Expiry Renewal Alert (7d)',
    ruleType: 'package_expiry_alert',
    daysThreshold: 7,
    actionMode: 'reminder_draft_and_notification',
  },
  {
    name: 'Stale CRM Lead Follow-Up Alert',
    ruleType: 'lead_stale_followup',
    daysThreshold: 1,
    actionMode: 'in_app_notification',
  },
  {
    name: 'Overdue Task Operations Digest',
    ruleType: 'task_overdue_digest',
    daysThreshold: 1,
    actionMode: 'in_app_notification',
  },
];

export async function seedDefaultAutomationRules(
  db: AppDatabase,
  ownerUserId: string,
): Promise<void> {
  await db
    .insert(automationRules)
    .values(
      DEFAULT_AUTOMATION_RULES.map((r) => ({
        name: r.name,
        ruleType: r.ruleType,
        daysThreshold: r.daysThreshold,
        actionMode: r.actionMode,
        isActive: true,
        createdBy: ownerUserId,
      })),
    )
    .onConflictDoNothing({ target: automationRules.name });
}

function getLastNMonthsIst(monthsCount: number): string[] {
  const current = getCurrentIstMonthIso();
  const [yStr, mStr] = current.split('-');
  const baseYear = Number(yStr);
  const baseMonth = Number(mStr);
  const result: string[] = [];

  for (let i = monthsCount - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(baseYear, baseMonth - 1 - i, 1));
    const yy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    result.push(`${yy}-${mm}`);
  }
  return result;
}

export async function getExecutiveAnalytics(
  db: AppDatabase,
  ctx: AuthContext,
  monthsCount = 6,
): Promise<ExecutiveAnalyticsReport> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const boundedMonths = Math.max(1, Math.min(12, Math.round(monthsCount)));
  const monthKeys = getLastNMonthsIst(boundedMonths);
  const includesSalaries = ctx.role === 'super_admin';

  let scopedClientIds: string[] | null = null;
  if (ctx.role !== 'super_admin') {
    scopedClientIds = await listAssignedClientIds(db, ctx.userId);
  }

  const hasClientScope = scopedClientIds === null || scopedClientIds.length > 0;

  const [invRows, payRows, expRows, contractRows, workRows, leadsList, tasksList, shootsList, branchesOverview] =
    await Promise.all([
      hasClientScope
        ? db
            .select()
            .from(invoices)
            .where(
              and(
                scopedClientIds ? inArray(invoices.clientId, scopedClientIds) : undefined,
                inArray(invoices.status, ['issued', 'partially_paid', 'paid']),
              ),
            )
        : Promise.resolve([]),
      hasClientScope
        ? db
            .select()
            .from(payments)
            .where(
              and(
                scopedClientIds ? inArray(payments.clientId, scopedClientIds) : undefined,
                eq(payments.status, 'recorded'),
              ),
            )
        : Promise.resolve([]),
      db.select().from(expenses).where(eq(expenses.approvalStatus, 'paid')),
      hasClientScope
        ? db
            .select()
            .from(clientContracts)
            .where(
              and(
                scopedClientIds ? inArray(clientContracts.clientId, scopedClientIds) : undefined,
                eq(clientContracts.lifecycleStatus, 'active'),
                eq(clientContracts.approvalStatus, 'approved'),
              ),
            )
        : Promise.resolve([]),
      hasClientScope
        ? db
            .select({ revisionCount: workItems.revisionCount })
            .from(workItems)
            .where(scopedClientIds ? inArray(workItems.clientId, scopedClientIds) : undefined)
        : Promise.resolve([]),
      listLeads(db, ctx),
      listTasks(db, ctx),
      listShoots(db, ctx),
      getBranchOverviewMetrics(db, ctx),
    ]);

  const filteredExpRows = expRows.filter((e) => {
    if (!includesSalaries && e.category === 'salaries') return false;
    if (scopedClientIds !== null) {
      if (!e.clientId) return false;
      return scopedClientIds.includes(e.clientId);
    }
    return true;
  });

  const monthlyTrend: MonthlyTrendPoint[] = monthKeys.map((month) => {
    const billedPaise = invRows
      .filter((i) => i.issueDate.startsWith(month))
      .reduce((s, i) => s + i.totalPaise, 0);
    const collectedPaise = payRows
      .filter((p) => p.paidAt.startsWith(month))
      .reduce((s, p) => s + p.amountPaise, 0);
    const expensesPaidPaise = filteredExpRows
      .filter((e) => (e.paidAt ?? e.expenseDate).startsWith(month))
      .reduce((s, e) => s + e.amountPaise, 0);
    return {
      month,
      billedPaise,
      collectedPaise,
      expensesPaidPaise,
      operatingProfitPaise: collectedPaise - expensesPaidPaise,
    };
  });

  const wonLeads = leadsList.filter((l) => l.stage === 'won');
  const lostLeads = leadsList.filter((l) => l.stage === 'lost');
  const openLeads = leadsList.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
  const sourceCounts = new Map<string, number>();
  for (const l of leadsList) {
    sourceCounts.set(l.source, (sourceCounts.get(l.source) ?? 0) + 1);
  }
  const topSources = Array.from(sourceCounts.entries())
    .map(([source, count]) => ({ source, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const funnel = {
    totalLeads: leadsList.length,
    openLeads: openLeads.length,
    wonLeads: wonLeads.length,
    lostLeads: lostLeads.length,
    conversionRatePct:
      leadsList.length > 0 ? Math.round((wonLeads.length / leadsList.length) * 100) : 0,
    pipelineValuePaise: openLeads.reduce((s, l) => s + l.estimatedValuePaise, 0),
    wonValuePaise: wonLeads.reduce((s, l) => s + l.estimatedValuePaise, 0),
    topSources,
  };

  const completedTasks = tasksList.filter((t) => t.status === 'done').length;
  const overdueTasks = tasksList.filter((t) => t.isOverdue).length;
  const confirmedShoots = shootsList.filter((s) => s.clientConfirmed).length;
  const totalRevisions = workRows.reduce((s, w) => s + w.revisionCount, 0);

  const sla = {
    totalTasks: tasksList.length,
    completedTasks,
    overdueTasks,
    taskCompletionRatePct:
      tasksList.length > 0 ? Math.round((completedTasks / tasksList.length) * 100) : 0,
    totalShoots: shootsList.length,
    confirmedShoots,
    shootConfirmRatePct:
      shootsList.length > 0 ? Math.round((confirmedShoots / shootsList.length) * 100) : 0,
    avgWorkRevisions:
      workRows.length > 0 ? Number((totalRevisions / workRows.length).toFixed(1)) : 0,
  };

  const today = getIstTodayIso();
  const plus30 = addDaysIso(today, 30);
  const expiringSoon = contractRows.filter((c) => c.endDate <= plus30);

  const renewals = {
    activeContractsCount: contractRows.length,
    activeValuePaise: contractRows.reduce((s, c) => s + c.netPricePaise, 0),
    expiringWithin30DaysCount: expiringSoon.length,
    expiringWithin30DaysValuePaise: expiringSoon.reduce((s, c) => s + c.netPricePaise, 0),
  };

  return {
    months: boundedMonths,
    includesSalaries,
    monthlyTrend,
    funnel,
    sla,
    renewals,
    branches: branchesOverview,
  };
}

export async function listAutomationRules(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<AutomationRuleRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  return db.select().from(automationRules).orderBy(automationRules.name);
}

export async function createAutomationRule(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    name: string;
    ruleType: AutomationRuleType;
    daysThreshold?: number;
    actionMode?: AutomationActionMode;
    isActive?: boolean;
  },
): Promise<AutomationRuleRecord> {
  requireOwnerApproval(ctx);

  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(automationRules)
        .values({
          name: input.name.trim(),
          ruleType: input.ruleType,
          daysThreshold: input.daysThreshold ?? 3,
          actionMode: input.actionMode ?? 'in_app_notification',
          isActive: input.isActive ?? true,
          createdBy: ctx.userId,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'automation_rule.created',
        entityType: 'automation_rule',
        entityId: row.id,
        afterJson: { name: row.name, ruleType: row.ruleType, daysThreshold: row.daysThreshold },
      });
      return row;
    });
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new AppError(409, 'CONFLICT', 'An automation rule with this name already exists');
    }
    throw err;
  }
}

export async function updateAutomationRule(
  db: AppDatabase,
  ctx: AuthContext,
  ruleId: string,
  patch: {
    daysThreshold?: number;
    actionMode?: AutomationActionMode;
    isActive?: boolean;
  },
): Promise<AutomationRuleRecord> {
  requireOwnerApproval(ctx);

  const [existing] = await db
    .select()
    .from(automationRules)
    .where(eq(automationRules.id, ruleId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Automation rule not found');
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(automationRules)
      .set({
        daysThreshold: patch.daysThreshold ?? existing.daysThreshold,
        actionMode: patch.actionMode ?? existing.actionMode,
        isActive: patch.isActive !== undefined ? patch.isActive : existing.isActive,
        updatedAt: new Date(),
      })
      .where(eq(automationRules.id, ruleId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'automation_rule.updated',
      entityType: 'automation_rule',
      entityId: ruleId,
      afterJson: { isActive: updated.isActive, daysThreshold: updated.daysThreshold },
    });
    return updated;
  });
}

export async function runAutomationRules(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<AutomationExecutionResult> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const rules = await db
    .select()
    .from(automationRules)
    .where(eq(automationRules.isActive, true));

  const today = getIstTodayIso();
  let scopedClientIds: string[] | null = null;
  if (ctx.role !== 'super_admin') {
    scopedClientIds = await listAssignedClientIds(db, ctx.userId);
  }
  const hasClients = scopedClientIds === null || scopedClientIds.length > 0;

  const [existingNotifs, invRows, contractRows, leadsList, tasksList] = await Promise.all([
    db
      .select({ type: notifications.type, createdAt: notifications.createdAt })
      .from(notifications)
      .where(eq(notifications.userId, ctx.userId)),
    hasClients
      ? db
          .select()
          .from(invoices)
          .where(
            and(
              scopedClientIds ? inArray(invoices.clientId, scopedClientIds) : undefined,
              inArray(invoices.status, ['issued', 'partially_paid']),
            ),
          )
      : Promise.resolve([]),
    hasClients
      ? db
          .select()
          .from(clientContracts)
          .where(
            and(
              scopedClientIds ? inArray(clientContracts.clientId, scopedClientIds) : undefined,
              eq(clientContracts.lifecycleStatus, 'active'),
              eq(clientContracts.approvalStatus, 'approved'),
            ),
          )
      : Promise.resolve([]),
    listLeads(db, ctx),
    listTasks(db, ctx, { overdueOnly: true }),
  ]);

  const sentTodayTypes = new Set(
    existingNotifs
      .filter((n) => formatIstDateFromTimestamp(n.createdAt) === today)
      .map((n) => n.type),
  );

  let notificationsCreated = 0;
  let reminderDraftsGenerated = 0;
  let shouldTriggerReminderBatch = false;
  const details: { ruleId: string; ruleName: string; matchedCount: number }[] = [];

  for (const rule of rules) {
    let matchedCount = 0;
    let notifTitle = '';
    let notifBody = '';
    const digestType = `auto_${rule.ruleType}`;

    if (rule.ruleType === 'invoice_overdue_digest') {
      const overdueCutoff = addDaysIso(today, -rule.daysThreshold);
      const matched = invRows.filter(
        (i) => i.outstandingPaise > 0 && i.dueDate <= overdueCutoff,
      );
      matchedCount = matched.length;
      notifTitle = `Automation: ${matchedCount} Overdue Invoice(s)`;
      notifBody = `Invoices overdue by ${rule.daysThreshold}+ days need follow-up.`;
    } else if (rule.ruleType === 'package_expiry_alert') {
      const expiryHorizon = addDaysIso(today, rule.daysThreshold);
      const matched = contractRows.filter((c) => c.endDate <= expiryHorizon);
      matchedCount = matched.length;
      notifTitle = `Automation: ${matchedCount} Package(s) Expiring Within ${rule.daysThreshold}d`;
      notifBody = 'Review upcoming contract renewals under Packages & Reminders.';
    } else if (rule.ruleType === 'lead_stale_followup') {
      const staleCutoff = addDaysIso(today, -rule.daysThreshold);
      const matched = leadsList.filter(
        (l) =>
          l.stage !== 'won' &&
          l.stage !== 'lost' &&
          Boolean(l.followUpDate) &&
          l.followUpDate! <= staleCutoff,
      );
      matchedCount = matched.length;
      notifTitle = `Automation: ${matchedCount} Stale Lead Follow-Up(s)`;
      notifBody = 'Check Leads / CRM to reconnect with prospects.';
    } else if (rule.ruleType === 'task_overdue_digest') {
      const taskCutoff = addDaysIso(today, -rule.daysThreshold);
      const matched = tasksList.filter((t) => t.dueDate <= taskCutoff);
      matchedCount = matched.length;
      notifTitle = `Automation: ${matchedCount} Overdue Task(s)`;
      notifBody = 'Open Tasks & Shoots to rebalance crew workload.';
    }

    if (matchedCount > 0) {
      if (!sentTodayTypes.has(digestType)) {
        await db.insert(notifications).values({
          userId: ctx.userId,
          type: digestType,
          title: notifTitle,
          body: notifBody,
        });
        sentTodayTypes.add(digestType);
        notificationsCreated += 1;
      }

      if (rule.actionMode === 'reminder_draft_and_notification') {
        shouldTriggerReminderBatch = true;
      }
    }

    await db
      .update(automationRules)
      .set({
        lastRunAt: new Date(),
        lastRunSummaryJson: { matchedCount, executedBy: ctx.userId, istDate: today },
        updatedAt: new Date(),
      })
      .where(eq(automationRules.id, rule.id));

    details.push({ ruleId: rule.id, ruleName: rule.name, matchedCount });
  }

  if (shouldTriggerReminderBatch) {
    const batch = await generateReminderDrafts(db, ctx, { channels: ['whatsapp', 'email'] });
    reminderDraftsGenerated = batch.createdCount;
  }

  await recordAuditLog(db, {
    actorUserId: ctx.userId,
    action: 'automation.executed',
    entityType: 'automation_rule',
    entityId: rules[0]?.id ?? ctx.userId,
    afterJson: {
      rulesEvaluated: rules.length,
      notificationsCreated,
      reminderDraftsGenerated,
    },
  });

  return {
    rulesEvaluated: rules.length,
    notificationsCreated,
    reminderDraftsGenerated,
    details,
  };
}
