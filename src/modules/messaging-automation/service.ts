import { and, desc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase, DbExecutor } from '@/db';
import {
  clientContracts,
  clients,
  invoices,
  messageTemplates,
  reminderDispatches,
  shoots,
  workItems,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import {
  addDaysIso,
  formatInrFromPaise,
  getIstTodayIso,
} from '@/modules/clients-packages/lifecycle';
import { listAssignedClientIds } from '@/modules/clients-packages/service';
import { recordAuditLog } from '@/modules/identity-access/audit';
import { assertClientAccess, assertHasRole, requireOwnerApproval } from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import {
  buildWhatsAppDeepLink,
  renderTemplateVariables,
  sendEmailViaProvider,
  sendWhatsAppViaProvider,
} from './provider';
import type {
  GenerateDraftsSummary,
  MessageTemplateRecord,
  ReminderChannel,
  ReminderDispatchRecord,
  ReminderDispatchStatus,
  ReminderTriggerType,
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

const DEFAULT_TEMPLATES: {
  name: string;
  triggerType: ReminderTriggerType;
  channel: ReminderChannel;
  dunningStage?: string | null;
  subject: string | null;
  bodyTemplate: string;
}[] = [
  {
    name: 'Payment Due Reminder (WhatsApp)',
    triggerType: 'payment_due',
    channel: 'whatsapp',
    dunningStage: null,
    subject: null,
    bodyTemplate:
      'Hi {{contact_name}}, gentle reminder from BizmaticX regarding invoice {{invoice_no}} for {{business_name}}. Pending balance is {{amount}} (due {{due_date}}). Pay online or share UTR: {{pay_url}}',
  },
  {
    name: 'Payment Due Reminder (Email)',
    triggerType: 'payment_due',
    channel: 'email',
    dunningStage: null,
    subject: 'Payment Reminder: Invoice {{invoice_no}} ({{business_name}})',
    bodyTemplate:
      'Hello {{contact_name}},\n\nThis is a reminder for Invoice {{invoice_no}} issued to {{business_name}}.\nOutstanding Amount: {{amount}}\nDue Date: {{due_date}}\n\nPay online or upload your UTR reference using this 1-click link: {{pay_url}}\n\nRegards,\nBizmaticX Team',
  },
  {
    name: 'Payment Courtesy Reminder T-3 (Email)',
    triggerType: 'payment_due',
    channel: 'email',
    dunningStage: 'T-3',
    subject: 'Upcoming Invoice {{invoice_no}} ({{amount}}) — Due {{due_date}}',
    bodyTemplate:
      'Hello {{contact_name}},\n\nJust a polite heads-up that Invoice {{invoice_no}} for {{business_name}} ({{amount}}) is scheduled for {{due_date}}.\n\nReview the invoice PDF or complete payment anytime here: {{pay_url}}\n\nRegards,\nBizmaticX Billing',
  },
  {
    name: 'Payment Due Today T0 (WhatsApp)',
    triggerType: 'payment_due',
    channel: 'whatsapp',
    dunningStage: 'T0',
    subject: null,
    bodyTemplate:
      'Hi {{contact_name}}, friendly reminder from BizmaticX: Invoice {{invoice_no}} ({{amount}}) for {{business_name}} is due on {{due_date}}. Pay online in 1 click or submit UTR proof: {{pay_url}}',
  },
  {
    name: 'Payment Gentle Follow-Up T+3 (WhatsApp)',
    triggerType: 'payment_due',
    channel: 'whatsapp',
    dunningStage: 'T+3',
    subject: null,
    bodyTemplate:
      'Hi {{contact_name}}, checking in on Invoice {{invoice_no}} ({{amount}}, due {{due_date}}). If you already transferred, kindly submit your UTR reference here so auto-reminders stop right away: {{pay_url}}',
  },
  {
    name: 'Payment Firm Follow-Up T+7 (WhatsApp)',
    triggerType: 'payment_due',
    channel: 'whatsapp',
    dunningStage: 'T+7',
    subject: null,
    bodyTemplate:
      'Hi {{contact_name}}, Invoice {{invoice_no}} for {{business_name}} has an overdue balance of {{amount}} (due {{due_date}}). Please clear today or upload payment proof here: {{pay_url}}',
  },
  {
    name: 'Package Renewal Alert (WhatsApp)',
    triggerType: 'package_expiring',
    channel: 'whatsapp',
    dunningStage: null,
    subject: null,
    bodyTemplate:
      'Hi {{contact_name}}, your {{package_name}} plan for {{business_name}} is scheduled to end on {{end_date}}. Reply here or check My Package to confirm renewal so campaigns stay uninterrupted.',
  },
  {
    name: 'Shoot Confirmation Reminder (WhatsApp)',
    triggerType: 'shoot_reminder',
    channel: 'whatsapp',
    dunningStage: null,
    subject: null,
    bodyTemplate:
      'Hi {{contact_name}}, upcoming shoot "{{shoot_title}}" for {{business_name}} is scheduled on {{shoot_date}}. Please click Confirm Shoot in your Work & Files portal.',
  },
  {
    name: 'Deliverable Review Ready (Email)',
    triggerType: 'work_review',
    channel: 'email',
    dunningStage: null,
    subject: 'Draft Ready for Review: {{business_name}}',
    bodyTemplate:
      'Hello {{contact_name}},\n\nYour deliverable "{{work_title}}" for {{business_name}} is ready for review in your BizmaticX portal under Work & Files.\n\nPlease review and approve or request adjustments.\n\nRegards,\nBizmaticX Studio',
  },
];

export async function seedDefaultMessageTemplates(
  db: AppDatabase,
  ownerUserId: string,
): Promise<void> {
  await db
    .insert(messageTemplates)
    .values(
      DEFAULT_TEMPLATES.map((t) => ({
        name: t.name,
        triggerType: t.triggerType,
        channel: t.channel,
        dunningStage: t.dunningStage ?? null,
        subject: t.subject,
        bodyTemplate: t.bodyTemplate,
        isActive: true,
        createdBy: ownerUserId,
      })),
    )
    .onConflictDoNothing({ target: messageTemplates.name });
}

async function assertScopedClient(
  db: DbExecutor,
  ctx: AuthContext,
  clientId: string,
): Promise<void> {
  if (ctx.role === 'super_admin') return;
  const assigned = await listAssignedClientIds(db, ctx.userId);
  assertClientAccess(ctx, clientId, assigned);
}

async function hydrateDispatches(
  db: DbExecutor,
  rows: (typeof reminderDispatches.$inferSelect)[],
): Promise<ReminderDispatchRecord[]> {
  if (rows.length === 0) return [];
  const clientIds = Array.from(new Set(rows.map((r) => r.clientId)));
  const clientRows = await db
    .select({ id: clients.id, businessName: clients.businessName })
    .from(clients)
    .where(inArray(clients.id, clientIds));
  const clientMap = new Map(clientRows.map((c) => [c.id, c.businessName]));

  return rows.map((r) => ({
    ...r,
    clientName: clientMap.get(r.clientId) ?? 'Client',
    waMeUrl:
      r.channel === 'whatsapp'
        ? buildWhatsAppDeepLink(r.recipientContact, r.renderedBody)
        : null,
  }));
}

export async function listMessageTemplates(
  db: AppDatabase,
  ctx: AuthContext,
): Promise<MessageTemplateRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  return db.select().from(messageTemplates).orderBy(messageTemplates.triggerType, messageTemplates.name);
}

export async function createMessageTemplate(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    name: string;
    triggerType: ReminderTriggerType;
    channel: ReminderChannel;
    dunningStage?: string | null;
    metaTemplateName?: string | null;
    metaTemplateLanguage?: string;
    subject?: string | null;
    bodyTemplate: string;
    isActive?: boolean;
  },
): Promise<MessageTemplateRecord> {
  requireOwnerApproval(ctx);

  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(messageTemplates)
        .values({
          name: input.name.trim(),
          triggerType: input.triggerType,
          channel: input.channel,
          dunningStage: input.dunningStage?.trim() || null,
          metaTemplateName: input.metaTemplateName?.trim() || null,
          metaTemplateLanguage: input.metaTemplateLanguage?.trim() || 'en',
          subject: input.subject?.trim() || null,
          bodyTemplate: input.bodyTemplate.trim(),
          isActive: input.isActive ?? true,
          createdBy: ctx.userId,
        })
        .returning();

      await recordAuditLog(tx, {
        actorUserId: ctx.userId,
        action: 'message_template.created',
        entityType: 'message_template',
        entityId: row.id,
        afterJson: { name: row.name, triggerType: row.triggerType, channel: row.channel },
      });
      return row;
    });
  } catch (err) {
    if (getPgErrorCode(err) === '23505') {
      throw new AppError(409, 'CONFLICT', 'A template with this name already exists');
    }
    throw err;
  }
}

export async function updateMessageTemplate(
  db: AppDatabase,
  ctx: AuthContext,
  templateId: string,
  patch: {
    name?: string;
    dunningStage?: string | null;
    metaTemplateName?: string | null;
    metaTemplateLanguage?: string;
    subject?: string | null;
    bodyTemplate?: string;
    isActive?: boolean;
  },
): Promise<MessageTemplateRecord> {
  requireOwnerApproval(ctx);

  const [existing] = await db
    .select()
    .from(messageTemplates)
    .where(eq(messageTemplates.id, templateId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Message template not found');
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(messageTemplates)
      .set({
        name: patch.name !== undefined ? patch.name.trim() : existing.name,
        dunningStage:
          patch.dunningStage !== undefined
            ? patch.dunningStage?.trim() || null
            : existing.dunningStage,
        metaTemplateName:
          patch.metaTemplateName !== undefined
            ? patch.metaTemplateName?.trim() || null
            : existing.metaTemplateName,
        metaTemplateLanguage:
          patch.metaTemplateLanguage !== undefined
            ? patch.metaTemplateLanguage.trim() || 'en'
            : existing.metaTemplateLanguage,
        subject: patch.subject !== undefined ? patch.subject?.trim() || null : existing.subject,
        bodyTemplate:
          patch.bodyTemplate !== undefined ? patch.bodyTemplate.trim() : existing.bodyTemplate,
        isActive: patch.isActive !== undefined ? patch.isActive : existing.isActive,
        updatedAt: new Date(),
      })
      .where(eq(messageTemplates.id, templateId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'message_template.updated',
      entityType: 'message_template',
      entityId: templateId,
      afterJson: { isActive: updated.isActive, name: updated.name },
    });
    return updated;
  });
}

export async function listReminderDispatches(
  db: AppDatabase,
  ctx: AuthContext,
  filter?: { status?: ReminderDispatchStatus; clientId?: string },
): Promise<ReminderDispatchRecord[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const conditions = [];
  if (ctx.role !== 'super_admin') {
    const assigned = await listAssignedClientIds(db, ctx.userId);
    if (assigned.length === 0) return [];
    conditions.push(inArray(reminderDispatches.clientId, assigned));
  }
  if (filter?.status) conditions.push(eq(reminderDispatches.status, filter.status));
  if (filter?.clientId) conditions.push(eq(reminderDispatches.clientId, filter.clientId));

  const rows = await db
    .select()
    .from(reminderDispatches)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(reminderDispatches.createdAt));

  return hydrateDispatches(db, rows);
}

export async function createCustomReminderDraft(
  db: AppDatabase,
  ctx: AuthContext,
  input: {
    clientId: string;
    templateId?: string | null;
    triggerType?: ReminderTriggerType;
    channel: ReminderChannel;
    recipientName?: string;
    recipientContact?: string;
    subject?: string | null;
    renderedBody: string;
  },
): Promise<ReminderDispatchRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  await assertScopedClient(db, ctx, input.clientId);

  const [clientRow] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, input.clientId))
    .limit(1);
  if (!clientRow) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  const contact =
    input.recipientContact?.trim() ||
    (input.channel === 'email' ? clientRow.email : clientRow.phone) ||
    '';
  if (!contact) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `Client has no ${input.channel === 'email' ? 'email address' : 'phone number'} on file`,
    );
  }

  const row = await db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(reminderDispatches)
      .values({
        clientId: clientRow.id,
        templateId: input.templateId ?? null,
        triggerType: input.triggerType ?? 'custom',
        channel: input.channel,
        recipientName: input.recipientName?.trim() || clientRow.contactName,
        recipientContact: contact,
        subject: input.subject?.trim() || null,
        renderedBody: input.renderedBody.trim(),
        status: 'draft',
        createdByUserId: ctx.userId,
      })
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'reminder_dispatch.created',
      entityType: 'reminder_dispatch',
      entityId: inserted.id,
      afterJson: { clientId: inserted.clientId, channel: inserted.channel, triggerType: inserted.triggerType },
    });
    return inserted;
  });

  const [hydrated] = await hydrateDispatches(db, [row]);
  return hydrated;
}

export async function generateReminderDrafts(
  db: AppDatabase,
  ctx: AuthContext,
  input?: { clientId?: string | null; channels?: ReminderChannel[] },
): Promise<GenerateDraftsSummary> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const channels = input?.channels && input.channels.length > 0 ? input.channels : (['whatsapp', 'email'] as ReminderChannel[]);

  let allowedClientIds: string[] | null = null;
  if (ctx.role !== 'super_admin') {
    allowedClientIds = await listAssignedClientIds(db, ctx.userId);
    if (allowedClientIds.length === 0) {
      return { createdCount: 0, skippedDuplicateCount: 0, drafts: [] };
    }
  }
  if (input?.clientId) {
    await assertScopedClient(db, ctx, input.clientId);
    allowedClientIds = [input.clientId];
  }

  const clientQueryConditions = [eq(clients.status, 'active')];
  if (allowedClientIds) {
    clientQueryConditions.push(inArray(clients.id, allowedClientIds));
  }
  const clientRows = await db
    .select()
    .from(clients)
    .where(and(...clientQueryConditions));
  if (clientRows.length === 0) {
    return { createdCount: 0, skippedDuplicateCount: 0, drafts: [] };
  }

  const clientMap = new Map(clientRows.map((c) => [c.id, c]));
  const scopedIds = clientRows.map((c) => c.id);
  const today = getIstTodayIso();
  const expiryHorizon = addDaysIso(today, 7);

  const [tplRows, invoiceRows, contractRows, shootRows, workRows] = await Promise.all([
    db.select().from(messageTemplates).where(eq(messageTemplates.isActive, true)),
    db
      .select()
      .from(invoices)
      .where(
        and(
          inArray(invoices.clientId, scopedIds),
          inArray(invoices.status, ['issued', 'partially_paid']),
        ),
      ),
    db
      .select()
      .from(clientContracts)
      .where(
        and(
          inArray(clientContracts.clientId, scopedIds),
          eq(clientContracts.lifecycleStatus, 'active'),
          eq(clientContracts.approvalStatus, 'approved'),
        ),
      ),
    db
      .select()
      .from(shoots)
      .where(
        and(
          inArray(shoots.clientId, scopedIds),
          eq(shoots.clientConfirmed, false),
          inArray(shoots.status, ['scheduled', 'confirmed']),
        ),
      ),
    db
      .select()
      .from(workItems)
      .where(and(inArray(workItems.clientId, scopedIds), eq(workItems.stage, 'review'))),
  ]);

  const pickTemplate = (trigger: ReminderTriggerType, channel: ReminderChannel) =>
    tplRows.find((t) => t.triggerType === trigger && t.channel === channel && !t.dunningStage) ??
    tplRows.find((t) => t.triggerType === trigger && t.channel === channel) ??
    null;

  interface CandidateDraft {
    clientId: string;
    invoiceId?: string | null;
    templateId: string | null;
    triggerType: ReminderTriggerType;
    channel: ReminderChannel;
    recipientName: string;
    recipientContact: string;
    subject: string | null;
    renderedBody: string;
    dedupeKey: string;
  }

  const candidates: CandidateDraft[] = [];

  for (const ch of channels) {
    // 1. Unpaid / overdue invoices
    const payTpl = pickTemplate('payment_due', ch);
    for (const inv of invoiceRows) {
      if (inv.outstandingPaise <= 0) continue;
      const cl = clientMap.get(inv.clientId);
      if (!cl) continue;
      const contact = ch === 'email' ? cl.email : cl.phone;
      if (!contact) continue;
      const vars = {
        contact_name: cl.contactName,
        business_name: cl.businessName,
        invoice_no: inv.invoiceNo,
        amount: formatInrFromPaise(inv.outstandingPaise),
        due_date: inv.dueDate,
      };
      const tplBody =
        payTpl?.bodyTemplate ??
        'Hi {{contact_name}}, reminder for invoice {{invoice_no}} ({{business_name}}) due {{due_date}}, balance {{amount}}.';
      candidates.push({
        clientId: cl.id,
        invoiceId: inv.id,
        templateId: payTpl?.id ?? null,
        triggerType: 'payment_due',
        channel: ch,
        recipientName: cl.contactName,
        recipientContact: contact,
        subject: payTpl?.subject ? renderTemplateVariables(payTpl.subject, vars) : `Payment Reminder: ${inv.invoiceNo}`,
        renderedBody: renderTemplateVariables(tplBody, vars),
        dedupeKey: `payment_due:${inv.id}:${ch}:${today}`,
      });
    }

    // 2. Expiring packages within 7 days
    const pkgTpl = pickTemplate('package_expiring', ch);
    for (const ct of contractRows) {
      if (ct.endDate > expiryHorizon) continue;
      const cl = clientMap.get(ct.clientId);
      if (!cl) continue;
      const contact = ch === 'email' ? cl.email : cl.phone;
      if (!contact) continue;
      const vars = {
        contact_name: cl.contactName,
        business_name: cl.businessName,
        package_name: ct.packageName,
        end_date: ct.endDate,
      };
      const tplBody =
        pkgTpl?.bodyTemplate ??
        'Hi {{contact_name}}, your {{package_name}} plan for {{business_name}} ends on {{end_date}}.';
      candidates.push({
        clientId: cl.id,
        templateId: pkgTpl?.id ?? null,
        triggerType: 'package_expiring',
        channel: ch,
        recipientName: cl.contactName,
        recipientContact: contact,
        subject: pkgTpl?.subject
          ? renderTemplateVariables(pkgTpl.subject, vars)
          : `Renewal Alert: ${ct.packageName}`,
        renderedBody: renderTemplateVariables(tplBody, vars),
        dedupeKey: `package_expiring:${ct.id}:${ch}:${today}`,
      });
    }

    // 3. Unconfirmed upcoming shoots
    const shootTpl = pickTemplate('shoot_reminder', ch);
    for (const sh of shootRows) {
      if (sh.shootDate < today) continue;
      const cl = clientMap.get(sh.clientId);
      if (!cl) continue;
      const contact = ch === 'email' ? cl.email : cl.phone;
      if (!contact) continue;
      const vars = {
        contact_name: cl.contactName,
        business_name: cl.businessName,
        shoot_title: sh.title,
        shoot_date: `${sh.shootDate} ${sh.shootTime} IST`,
      };
      const tplBody =
        shootTpl?.bodyTemplate ??
        'Hi {{contact_name}}, shoot "{{shoot_title}}" for {{business_name}} is on {{shoot_date}}. Please confirm in portal.';
      candidates.push({
        clientId: cl.id,
        templateId: shootTpl?.id ?? null,
        triggerType: 'shoot_reminder',
        channel: ch,
        recipientName: cl.contactName,
        recipientContact: contact,
        subject: shootTpl?.subject
          ? renderTemplateVariables(shootTpl.subject, vars)
          : `Confirm Shoot: ${sh.title}`,
        renderedBody: renderTemplateVariables(tplBody, vars),
        dedupeKey: `shoot_reminder:${sh.id}:${ch}:${today}`,
      });
    }

    // 4. Deliverables awaiting client review
    const workTpl = pickTemplate('work_review', ch);
    for (const wk of workRows) {
      const cl = clientMap.get(wk.clientId);
      if (!cl) continue;
      const contact = ch === 'email' ? cl.email : cl.phone;
      if (!contact) continue;
      const vars = {
        contact_name: cl.contactName,
        business_name: cl.businessName,
        work_title: wk.title,
      };
      const tplBody =
        workTpl?.bodyTemplate ??
        'Hi {{contact_name}}, deliverable "{{work_title}}" for {{business_name}} is ready for review in your portal.';
      candidates.push({
        clientId: cl.id,
        templateId: workTpl?.id ?? null,
        triggerType: 'work_review',
        channel: ch,
        recipientName: cl.contactName,
        recipientContact: contact,
        subject: workTpl?.subject
          ? renderTemplateVariables(workTpl.subject, vars)
          : `Ready for Review: ${wk.title}`,
        renderedBody: renderTemplateVariables(tplBody, vars),
        dedupeKey: `work_review:${wk.id}:${ch}:${today}`,
      });
    }
  }

  if (candidates.length === 0) {
    return { createdCount: 0, skippedDuplicateCount: 0, drafts: [] };
  }

  const dedupeKeys = candidates.map((c) => c.dedupeKey);
  const existingKeys = await db
    .select({ dedupeKey: reminderDispatches.dedupeKey })
    .from(reminderDispatches)
    .where(
      and(
        inArray(reminderDispatches.dedupeKey, dedupeKeys),
        inArray(reminderDispatches.status, ['draft', 'sent']),
      ),
    );
  const existingSet = new Set(existingKeys.map((e) => e.dedupeKey).filter(Boolean));

  const toInsert = candidates.filter((c) => !existingSet.has(c.dedupeKey));
  const skippedDuplicateCount = candidates.length - toInsert.length;

  if (toInsert.length === 0) {
    return { createdCount: 0, skippedDuplicateCount, drafts: [] };
  }

  const insertedRows = await db.transaction(async (tx) => {
    const rows = await tx
      .insert(reminderDispatches)
      .values(
        toInsert.map((c) => ({
          clientId: c.clientId,
          invoiceId: c.invoiceId ?? null,
          templateId: c.templateId,
          triggerType: c.triggerType,
          channel: c.channel,
          recipientName: c.recipientName,
          recipientContact: c.recipientContact,
          subject: c.subject,
          renderedBody: c.renderedBody,
          dedupeKey: c.dedupeKey,
          status: 'draft' as const,
          createdByUserId: ctx.userId,
        })),
      )
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'reminder_dispatch.batch_generated',
      entityType: 'reminder_dispatch',
      entityId: rows[0].id,
      afterJson: { createdCount: rows.length, skippedDuplicateCount },
    });

    return rows;
  });

  const hydrated = await hydrateDispatches(db, insertedRows);
  return { createdCount: hydrated.length, skippedDuplicateCount, drafts: hydrated };
}

export async function updateReminderDraft(
  db: AppDatabase,
  ctx: AuthContext,
  dispatchId: string,
  patch: { subject?: string | null; renderedBody?: string; status?: 'draft' | 'cancelled' },
): Promise<ReminderDispatchRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(reminderDispatches)
    .where(eq(reminderDispatches.id, dispatchId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Reminder draft not found');
  }
  await assertScopedClient(db, ctx, existing.clientId);

  if (existing.status !== 'draft' && existing.status !== 'failed') {
    throw new AppError(409, 'CONFLICT', 'Only draft or failed reminders can be modified');
  }

  const [updated] = await db
    .update(reminderDispatches)
    .set({
      subject: patch.subject !== undefined ? patch.subject?.trim() || null : existing.subject,
      renderedBody:
        patch.renderedBody !== undefined ? patch.renderedBody.trim() : existing.renderedBody,
      status: patch.status ?? existing.status,
      updatedAt: new Date(),
    })
    .where(eq(reminderDispatches.id, dispatchId))
    .returning();

  const [hydrated] = await hydrateDispatches(db, [updated]);
  return hydrated;
}

export async function dispatchReminder(
  db: AppDatabase,
  ctx: AuthContext,
  dispatchId: string,
): Promise<ReminderDispatchRecord> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);

  const [existing] = await db
    .select()
    .from(reminderDispatches)
    .where(eq(reminderDispatches.id, dispatchId))
    .limit(1);
  if (!existing) {
    throw new AppError(404, 'NOT_FOUND', 'Reminder draft not found');
  }
  await assertScopedClient(db, ctx, existing.clientId);

  if (existing.status === 'sent' || existing.status === 'cancelled') {
    throw new AppError(409, 'CONFLICT', `Reminder is already ${existing.status}`);
  }

  const result =
    existing.channel === 'email'
      ? await sendEmailViaProvider({
          to: existing.recipientContact,
          subject: existing.subject || 'Update from BizmaticX',
          body: existing.renderedBody,
        })
      : await sendWhatsAppViaProvider({
          phone: existing.recipientContact,
          body: existing.renderedBody,
        });

  const now = new Date();
  const [updated] = await db.transaction(async (tx) => {
    const [row] = await tx
      .update(reminderDispatches)
      .set({
        status: result.ok ? 'sent' : 'failed',
        deliveryMode: result.deliveryMode,
        providerMessageId: result.providerMessageId,
        errorMessage: result.errorMessage,
        reviewedByUserId: ctx.userId,
        sentAt: result.ok ? now : null,
        updatedAt: now,
      })
      .where(eq(reminderDispatches.id, dispatchId))
      .returning();

    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: result.ok ? 'reminder_dispatch.sent' : 'reminder_dispatch.failed',
      entityType: 'reminder_dispatch',
      entityId: row.id,
      afterJson: {
        clientId: row.clientId,
        channel: row.channel,
        deliveryMode: result.deliveryMode,
        ok: result.ok,
      },
    });
    return [row];
  });

  const [hydrated] = await hydrateDispatches(db, [updated]);
  return hydrated;
}
