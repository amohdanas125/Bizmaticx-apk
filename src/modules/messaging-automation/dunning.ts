import { and, asc, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import {
  clients,
  invoiceProofSubmissions,
  invoices,
  messageTemplates,
  notifications,
  reminderDispatches,
} from '@/db/schema';
import { AppError } from '@/lib/api-error';
import { getAppBaseUrl } from '@/lib/env';
import { getOrCreateInvoicePayToken, buildInvoicePayUrl } from '@/modules/billing-payments/pay-token-store';
import { formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { recordAuditLog } from '@/modules/identity-access/audit';
import {
  resolveClientOwnerAndManagerUserIds,
  resolveClientPortalUserIds,
  sendWebPushToUsers,
} from '@/modules/support-notifications/push';
import {
  buildBrandedPaymentEmailHtml,
  buildWhatsAppDeepLink,
  renderTemplateVariables,
  sendEmailViaProvider,
  sendWhatsAppViaProvider,
  type MetaWhatsAppTemplateOptions,
} from './provider';
import type { DunningRunSummary, ReminderChannel } from './types';

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function parseIsoUtcMs(dateIso: string): number {
  const [y, m, d] = dateIso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function diffDaysFromDue(todayIst: string, dueDateIso: string): number {
  return Math.round((parseIsoUtcMs(todayIst) - parseIsoUtcMs(dueDateIso)) / DAY_MS);
}

/**
 * Business hours guard: Monday-Saturday, 10:00 AM - 6:59 PM IST.
 * Prevents disturbing clients late at night or on Sundays during automated runs.
 */
export function isWithinIstBusinessHours(now = new Date()): boolean {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const dayOfWeek = ist.getUTCDay(); // 0 = Sunday
  const hour = ist.getUTCHours();
  return dayOfWeek !== 0 && hour >= 10 && hour <= 18;
}

export interface DunningStageDecision {
  stage: string;
  daysPastDue: number;
  headline: string;
  badgeLabel: string;
  isEscalation: boolean;
  toneSummary: string;
}

/**
 * Determines the current polite-to-firm dunning stage for an unpaid invoice without daily spam.
 * Skips earlier stages if an invoice enters already overdue, and only advances weekly after Day 21.
 */
export function resolveDunningStage(params: {
  todayIst: string;
  dueDate: string;
  dispatchedStages: ReadonlySet<string>;
}): DunningStageDecision | null {
  const daysPastDue = diffDaysFromDue(params.todayIst, params.dueDate);

  if (daysPastDue < -3) {
    return null;
  }

  let stage: string;
  let headline: string;
  let badgeLabel: string;
  let isEscalation = false;
  let toneSummary: string;

  if (daysPastDue < 0) {
    stage = 'T-3';
    headline = 'Upcoming Invoice Courtesy Reminder';
    badgeLabel = `Due in ${Math.abs(daysPastDue)} day${Math.abs(daysPastDue) === 1 ? '' : 's'}`;
    toneSummary = 'gentle pre-due courtesy notice';
  } else if (daysPastDue <= 2) {
    stage = 'T0';
    headline = daysPastDue === 0 ? 'Payment Due Today' : 'Payment Due Reminder';
    badgeLabel = daysPastDue === 0 ? 'Due Today' : `${daysPastDue}d past due`;
    toneSummary = 'clear due-date reminder';
  } else if (daysPastDue <= 6) {
    stage = 'T+3';
    headline = 'Gentle Payment Follow-Up';
    badgeLabel = `${daysPastDue} days overdue`;
    toneSummary = 'friendly check-in';
  } else if (daysPastDue <= 13) {
    stage = 'T+7';
    headline = 'Important: Overdue Invoice Follow-Up';
    badgeLabel = `${daysPastDue} days overdue`;
    isEscalation = true;
    toneSummary = 'firm business follow-up';
  } else if (daysPastDue <= 20) {
    stage = 'T+14';
    headline = 'Action Required: Overdue Invoice Notice';
    badgeLabel = `${daysPastDue} days overdue`;
    isEscalation = true;
    toneSummary = 'urgent overdue notice';
  } else if (daysPastDue <= 27) {
    stage = 'T+21';
    headline = 'Final Account Attention: Overdue Balance';
    badgeLabel = `${daysPastDue} days overdue`;
    isEscalation = true;
    toneSummary = 'account manager escalation';
  } else {
    const weekBucket = Math.floor(daysPastDue / 7);
    stage = `WEEKLY_W${weekBucket}`;
    headline = 'Account Balance Follow-Up';
    badgeLabel = `${daysPastDue} days overdue`;
    isEscalation = true;
    toneSummary = 'weekly follow-up until settled';
  }

  if (params.dispatchedStages.has(stage)) {
    return null;
  }

  return { stage, daysPastDue, headline, badgeLabel, isEscalation, toneSummary };
}

function buildStageDefaultCopy(params: {
  stage: DunningStageDecision;
  contactName: string;
  businessName: string;
  invoiceNo: string;
  amountFormatted: string;
  dueDate: string;
  payUrl: string;
  channel: ReminderChannel;
}): { subject: string; textBody: string; paragraphs: string[] } {
  const { stage, contactName, businessName, invoiceNo, amountFormatted, dueDate, payUrl, channel } =
    params;

  let subject: string;
  let paragraphs: string[];

  if (stage.stage === 'T-3') {
    subject = `Upcoming Invoice ${invoiceNo} (${amountFormatted}) — Due ${dueDate}`;
    paragraphs = [
      `This is a quick courtesy heads-up that Invoice ${invoiceNo} for ${businessName} (${amountFormatted}) is scheduled for ${dueDate}.`,
      `You can review the invoice PDF or complete payment anytime using the secure link below.`,
    ];
  } else if (stage.stage === 'T0') {
    subject = `Due Today: Invoice ${invoiceNo} (${amountFormatted}) — ${businessName}`;
    paragraphs = [
      `Invoice ${invoiceNo} for ${businessName} (${amountFormatted}) is due on ${dueDate}.`,
      `Use the 1-click payment link below to pay online instantly or submit your UPI/bank UTR reference.`,
    ];
  } else if (stage.stage === 'T+3') {
    subject = `Gentle Follow-Up: Invoice ${invoiceNo} (${amountFormatted})`;
    paragraphs = [
      `Checking in regarding Invoice ${invoiceNo} (${amountFormatted}), which was due on ${dueDate}.`,
      `If you have already completed the transfer, simply open the link below to submit your UTR screenshot so our system stops future reminders immediately.`,
    ];
  } else if (stage.stage === 'T+7') {
    subject = `Payment Reminder (7+ Days Overdue): Invoice ${invoiceNo}`;
    paragraphs = [
      `Invoice ${invoiceNo} for ${businessName} remains unpaid with a balance of ${amountFormatted} (due ${dueDate}).`,
      `Please clear the pending balance today or upload your payment UTR proof via the link below so your agency schedule stays uninterrupted.`,
    ];
  } else {
    subject = `Urgent Payment Notice: Invoice ${invoiceNo} (${amountFormatted})`;
    paragraphs = [
      `Our records show Invoice ${invoiceNo} for ${businessName} (${amountFormatted}, due ${dueDate}) is still pending settlement.`,
      `Please complete the payment via the secure link below or reach out to your BizmaticX account manager if you need a payment date adjustment.`,
    ];
  }

  if (channel === 'whatsapp') {
    const textBody = [
      `Hi ${contactName}, ${paragraphs[0]}`,
      paragraphs[1],
      `Pay / Upload UTR: ${payUrl}`,
      `- BizmaticX Billing`,
    ].join('\n\n');
    return { subject, textBody, paragraphs };
  }

  const textBody = [
    `Hello ${contactName} (${businessName}),`,
    ...paragraphs,
    `Invoice: ${invoiceNo}`,
    `Pending Balance: ${amountFormatted}`,
    `Due Date: ${dueDate}`,
    `1-Click Pay / Submit UTR: ${payUrl}`,
    `Regards,\nBizmaticX Agency Billing`,
  ].join('\n\n');

  return { subject, textBody, paragraphs };
}

export async function runAutomatedPaymentDunning(
  db: AppDatabase,
  options?: {
    actorUserId?: string | null;
    clientId?: string | null;
    invoiceId?: string | null;
    dryRun?: boolean;
    forceOutsideHours?: boolean;
    now?: Date;
  },
): Promise<DunningRunSummary> {
  const now = options?.now ?? new Date();
  const todayIst = getIstTodayIso(now);
  const withinBusinessHours = isWithinIstBusinessHours(now);

  if (!withinBusinessHours && !options?.forceOutsideHours) {
    return {
      istDate: todayIst,
      withinBusinessHours: false,
      skippedOutsideHours: true,
      evaluatedInvoicesCount: 0,
      sentCount: 0,
      draftedCount: 0,
      skippedPausedCount: 0,
      skippedPendingProofCount: 0,
      skippedNotDueYetCount: 0,
      skippedAlreadyDispatchedCount: 0,
      failedCount: 0,
      pushSentCount: 0,
      details: [],
    };
  }

  const invConditions = [inArray(invoices.status, ['issued', 'partially_paid'])];
  if (options?.clientId) invConditions.push(eq(invoices.clientId, options.clientId));
  if (options?.invoiceId) invConditions.push(eq(invoices.id, options.invoiceId));

  const openInvoiceRows = await db
    .select()
    .from(invoices)
    .where(and(...invConditions))
    .orderBy(invoices.dueDate);

  const unpaidInvoices = openInvoiceRows.filter((i) => i.outstandingPaise > 0);
  if (unpaidInvoices.length === 0) {
    return {
      istDate: todayIst,
      withinBusinessHours,
      skippedOutsideHours: false,
      evaluatedInvoicesCount: 0,
      sentCount: 0,
      draftedCount: 0,
      skippedPausedCount: 0,
      skippedPendingProofCount: 0,
      skippedNotDueYetCount: 0,
      skippedAlreadyDispatchedCount: 0,
      failedCount: 0,
      pushSentCount: 0,
      details: [],
    };
  }

  const clientIds = Array.from(new Set(unpaidInvoices.map((i) => i.clientId)));
  const invoiceIds = unpaidInvoices.map((i) => i.id);

  const [clientRows, pendingProofs, existingDispatches, activeTemplates] = await Promise.all([
    db.select().from(clients).where(inArray(clients.id, clientIds)),
    db
      .select({ invoiceId: invoiceProofSubmissions.invoiceId })
      .from(invoiceProofSubmissions)
      .where(
        and(
          inArray(invoiceProofSubmissions.invoiceId, invoiceIds),
          eq(invoiceProofSubmissions.status, 'pending_review'),
        ),
      ),
    db
      .select({
        invoiceId: reminderDispatches.invoiceId,
        dunningStage: reminderDispatches.dunningStage,
        dedupeKey: reminderDispatches.dedupeKey,
        status: reminderDispatches.status,
      })
      .from(reminderDispatches)
      .where(
        and(
          inArray(reminderDispatches.invoiceId, invoiceIds),
          inArray(reminderDispatches.status, ['sent', 'draft']),
        ),
      ),
    db
      .select()
      .from(messageTemplates)
      .where(and(eq(messageTemplates.triggerType, 'payment_due'), eq(messageTemplates.isActive, true))),
  ]);

  const clientMap = new Map(clientRows.map((c) => [c.id, c]));
  const pendingProofInvoiceIds = new Set(pendingProofs.map((p) => p.invoiceId));

  const dispatchedStagesByInvoice = new Map<string, Set<string>>();
  const existingDedupeKeys = new Set<string>();
  for (const d of existingDispatches) {
    if (d.dedupeKey) existingDedupeKeys.add(d.dedupeKey);
    if (d.invoiceId && d.dunningStage) {
      const set = dispatchedStagesByInvoice.get(d.invoiceId) ?? new Set<string>();
      set.add(d.dunningStage);
      dispatchedStagesByInvoice.set(d.invoiceId, set);
    }
  }

  let sentCount = 0;
  let draftedCount = 0;
  let skippedPausedCount = 0;
  let skippedPendingProofCount = 0;
  let skippedNotDueYetCount = 0;
  let skippedAlreadyDispatchedCount = 0;
  let failedCount = 0;
  let pushSentCount = 0;
  const details: DunningRunSummary['details'] = [];

  for (const inv of unpaidInvoices) {
    const client = clientMap.get(inv.clientId);
    if (!client || client.status !== 'active') {
      skippedPausedCount += 1;
      details.push({
        invoiceId: inv.id,
        invoiceNo: inv.invoiceNo,
        clientName: client?.businessName ?? 'Client',
        stage: null,
        outcome: 'paused',
      });
      continue;
    }

    const clientPaused =
      !client.autoRemindersEnabled ||
      client.reminderMode === 'paused' ||
      Boolean(client.remindersPausedUntil && client.remindersPausedUntil >= todayIst);
    const invoicePaused =
      inv.autoRemindersPaused ||
      Boolean(inv.remindersPausedUntil && inv.remindersPausedUntil >= todayIst);

    if (clientPaused || invoicePaused) {
      skippedPausedCount += 1;
      details.push({
        invoiceId: inv.id,
        invoiceNo: inv.invoiceNo,
        clientName: client.businessName,
        stage: null,
        outcome: 'paused',
      });
      continue;
    }

    if (pendingProofInvoiceIds.has(inv.id)) {
      skippedPendingProofCount += 1;
      details.push({
        invoiceId: inv.id,
        invoiceNo: inv.invoiceNo,
        clientName: client.businessName,
        stage: null,
        outcome: 'pending_proof',
      });
      continue;
    }

    const prevStages = dispatchedStagesByInvoice.get(inv.id) ?? new Set<string>();
    const decision = resolveDunningStage({
      todayIst,
      dueDate: inv.dueDate,
      dispatchedStages: prevStages,
    });

    if (!decision) {
      const daysDiff = diffDaysFromDue(todayIst, inv.dueDate);
      if (daysDiff < -3) {
        skippedNotDueYetCount += 1;
        details.push({
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          clientName: client.businessName,
          stage: null,
          outcome: 'not_due_yet',
        });
      } else {
        skippedAlreadyDispatchedCount += 1;
        details.push({
          invoiceId: inv.id,
          invoiceNo: inv.invoiceNo,
          clientName: client.businessName,
          stage: inv.dunningStage,
          outcome: 'already_dispatched',
        });
      }
      continue;
    }

    if (options?.dryRun) {
      details.push({
        invoiceId: inv.id,
        invoiceNo: inv.invoiceNo,
        clientName: client.businessName,
        stage: decision.stage,
        outcome: client.reminderMode === 'draft_only' ? 'drafted' : 'sent',
      });
      continue;
    }

    const payToken = await getOrCreateInvoicePayToken(db, inv.id, client.id);
    const payUrl = buildInvoicePayUrl(payToken);
    const amountFormatted = formatInrFromPaise(inv.outstandingPaise);

    // T-3 courtesy goes on Email (if available), T0+ goes on both Email & WhatsApp
    const targetChannels: ReminderChannel[] =
      decision.stage === 'T-3' && client.email ? ['email'] : ['email', 'whatsapp'];

    let invoiceSentAny = false;
    let invoiceFailedAny = false;

    for (const ch of targetChannels) {
      const contact = ch === 'email' ? client.email : client.phone;
      if (!contact) continue;

      const dedupeKey = `dunning:${inv.id}:${decision.stage}:${ch}`;
      if (existingDedupeKeys.has(dedupeKey)) continue;

      const matchedTpl =
        activeTemplates.find((t) => t.channel === ch && t.dunningStage === decision.stage) ??
        activeTemplates.find((t) => t.channel === ch && !t.dunningStage) ??
        null;

      const copy = buildStageDefaultCopy({
        stage: decision,
        contactName: client.contactName,
        businessName: client.businessName,
        invoiceNo: inv.invoiceNo,
        amountFormatted,
        dueDate: inv.dueDate,
        payUrl,
        channel: ch,
      });

      const vars: Record<string, string> = {
        contact_name: client.contactName,
        business_name: client.businessName,
        invoice_no: inv.invoiceNo,
        amount: amountFormatted,
        due_date: inv.dueDate,
        pay_url: payUrl,
        stage_label: decision.badgeLabel,
      };

      const renderedBody = matchedTpl
        ? renderTemplateVariables(matchedTpl.bodyTemplate, vars)
        : copy.textBody;
      const renderedSubject =
        ch === 'email'
          ? matchedTpl?.subject
            ? renderTemplateVariables(matchedTpl.subject, vars)
            : copy.subject
          : null;

      if (client.reminderMode === 'draft_only') {
        await db.insert(reminderDispatches).values({
          clientId: client.id,
          invoiceId: inv.id,
          templateId: matchedTpl?.id ?? null,
          triggerType: 'payment_due',
          channel: ch,
          dunningStage: decision.stage,
          recipientName: client.contactName,
          recipientContact: contact,
          subject: renderedSubject,
          renderedBody,
          dedupeKey,
          status: 'draft',
          createdByUserId: options?.actorUserId ?? null,
        });
        existingDedupeKeys.add(dedupeKey);
        draftedCount += 1;
        continue;
      }

      let sendRes;
      if (ch === 'email') {
        const html = buildBrandedPaymentEmailHtml({
          badgeLabel: decision.badgeLabel,
          headline: decision.headline,
          contactName: client.contactName,
          businessName: client.businessName,
          invoiceNo: inv.invoiceNo,
          amountFormatted,
          dueDate: inv.dueDate,
          bodyParagraphs: copy.paragraphs,
          ctaLabel: 'Pay Online / Upload UTR Proof',
          ctaUrl: payUrl,
          secondaryNote: `If you prefer, you can also sign in at ${getAppBaseUrl()}/my-payments to download the Non-GST Invoice PDF.`,
        });
        sendRes = await sendEmailViaProvider({
          to: contact,
          subject: renderedSubject || copy.subject,
          body: renderedBody,
          html,
        });
      } else {
        const templateName =
          matchedTpl?.metaTemplateName?.trim() ||
          process.env.WHATSAPP_PAYMENT_TEMPLATE_NAME?.trim() ||
          null;
        const metaTemplate: MetaWhatsAppTemplateOptions | null = templateName
          ? {
              name: templateName,
              language: matchedTpl?.metaTemplateLanguage || 'en',
              bodyParams: [
                client.contactName,
                inv.invoiceNo,
                amountFormatted,
                inv.dueDate,
              ],
              buttonUrlSuffix: payToken,
            }
          : null;

        sendRes = await sendWhatsAppViaProvider({
          phone: contact,
          body: renderedBody,
          metaTemplate,
        });
      }

      await db.insert(reminderDispatches).values({
        clientId: client.id,
        invoiceId: inv.id,
        templateId: matchedTpl?.id ?? null,
        triggerType: 'payment_due',
        channel: ch,
        dunningStage: decision.stage,
        recipientName: client.contactName,
        recipientContact: contact,
        subject: renderedSubject,
        renderedBody,
        dedupeKey,
        status: sendRes.ok ? 'sent' : 'failed',
        deliveryMode: sendRes.deliveryMode,
        providerMessageId: sendRes.providerMessageId,
        errorMessage: sendRes.errorMessage,
        sentAt: sendRes.ok ? now : null,
        createdByUserId: options?.actorUserId ?? null,
      });
      existingDedupeKeys.add(dedupeKey);

      if (sendRes.ok) {
        sentCount += 1;
        invoiceSentAny = true;
      } else {
        failedCount += 1;
        invoiceFailedAny = true;
      }
    }

    if (client.reminderMode === 'auto_send' && inv.dunningStage !== decision.stage) {
      await db
        .update(invoices)
        .set({
          dunningStage: decision.stage,
          lastRemindedAt: now,
          updatedAt: now,
        })
        .where(eq(invoices.id, inv.id));

      // Notify client portal users + send PWA Web Push & Android FCM voice alert (independent of email/WhatsApp delivery)
      const clientUserIds = await resolveClientPortalUserIds(db, client.id);
      if (clientUserIds.length > 0) {
        await db.insert(notifications).values(
          clientUserIds.map((uid) => ({
            userId: uid,
            type: 'payment_due',
            title: `${decision.headline}: ${inv.invoiceNo}`,
            body: `Balance ${amountFormatted} (due ${inv.dueDate}). Tap to pay online or upload UTR proof.`,
          })),
        );

        const pushRes = await sendWebPushToUsers(db, clientUserIds, {
          title: `${decision.headline}: ${inv.invoiceNo}`,
          body: `Balance ${amountFormatted} (${decision.badgeLabel}). It's time to pay BizmaticX — tap to complete payment.`,
          url: `/pay/${payToken}`,
          tag: `dunning-${inv.id}-${decision.stage}`,
          soundCue: 'payment',
          voiceCue: 'payment_due',
        });
        pushSentCount += pushRes.sent;
      }

      // Escalate overdue Stage T+7+ to Agency Owner / Managers
      if (decision.isEscalation) {
        const staffIds = await resolveClientOwnerAndManagerUserIds(db, client.id);
        if (staffIds.length > 0) {
          await db.insert(notifications).values(
            staffIds.map((uid) => ({
              userId: uid,
              type: 'payment_overdue_escalation',
              title: `Escalation (${decision.stage}): ${client.businessName}`,
              body: `Invoice ${inv.invoiceNo} (${amountFormatted}) is ${decision.badgeLabel}.`,
            })),
          );
          const staffPush = await sendWebPushToUsers(db, staffIds, {
            title: `Overdue Alert (${decision.stage}): ${client.businessName}`,
            body: `Invoice ${inv.invoiceNo} — ${amountFormatted} (${decision.badgeLabel}).`,
            url: '/admin/reminders',
            tag: `escalation-${inv.id}-${decision.stage}`,
            soundCue: 'chime',
          });
          pushSentCount += staffPush.sent;
        }
      }
    }

    details.push({
      invoiceId: inv.id,
      invoiceNo: inv.invoiceNo,
      clientName: client.businessName,
      stage: decision.stage,
      outcome: invoiceFailedAny && !invoiceSentAny
        ? 'failed'
        : client.reminderMode === 'draft_only'
          ? 'drafted'
          : 'sent',
    });
  }

  await recordAuditLog(db, {
    actorUserId: options?.actorUserId ?? null,
    action: options?.dryRun ? 'dunning.previewed' : 'dunning.executed',
    entityType: 'reminder_dispatch',
    entityId: options?.invoiceId ?? options?.clientId ?? 'batch',
    afterJson: {
      istDate: todayIst,
      evaluatedInvoicesCount: unpaidInvoices.length,
      sentCount,
      draftedCount,
      skippedPausedCount,
      skippedPendingProofCount,
      failedCount,
      pushSentCount,
    },
  });

  return {
    istDate: todayIst,
    withinBusinessHours,
    skippedOutsideHours: false,
    evaluatedInvoicesCount: unpaidInvoices.length,
    sentCount,
    draftedCount,
    skippedPausedCount,
    skippedPendingProofCount,
    skippedNotDueYetCount,
    skippedAlreadyDispatchedCount,
    failedCount,
    pushSentCount,
    details,
  };
}

/**
 * Sends a polite payment confirmation / receipt notice to the client (Email + WhatsApp)
 * once an invoice payment is confirmed or settled in full.
 */
export async function sendPaymentReceiptConfirmation(
  db: AppDatabase,
  params: {
    clientId: string;
    invoiceId: string | null;
    invoiceNo: string | null;
    paymentId: string;
    amountPaise: number;
    mode: string;
    reference?: string | null;
    isFullyPaid: boolean;
  },
): Promise<void> {
  const [client] = await db.select().from(clients).where(eq(clients.id, params.clientId)).limit(1);
  if (!client) return;

  const amountFormatted = formatInrFromPaise(params.amountPaise);
  const invLabel = params.invoiceNo ? `for Invoice ${params.invoiceNo}` : 'on your account';
  const portalUrl = `${getAppBaseUrl()}/my-payments`;
  const subject = params.invoiceNo
    ? `Payment Received: ${params.invoiceNo} (${amountFormatted})`
    : `Payment Confirmed (${amountFormatted}) — BizmaticX`;

  const bodyText = [
    `Hello ${client.contactName} (${client.businessName}),`,
    `Thank you! We have received your payment of ${amountFormatted} ${invLabel} via ${params.mode.toUpperCase()}${params.reference ? ` (Ref: ${params.reference})` : ''}.`,
    params.isFullyPaid
      ? `This invoice is now settled in full — automated reminders for this invoice have been stopped.`
      : `Your payment has been allocated to your invoice balance.`,
    `View receipt & invoices: ${portalUrl}`,
    `Regards,\nBizmaticX Agency Billing`,
  ].join('\n\n');

  if (client.email) {
    const dedupeKey = `receipt:${params.paymentId}:email`;
    const [existing] = await db
      .select({ id: reminderDispatches.id })
      .from(reminderDispatches)
      .where(eq(reminderDispatches.dedupeKey, dedupeKey))
      .limit(1);

    if (!existing) {
      const html = buildBrandedPaymentEmailHtml({
        badgeLabel: params.isFullyPaid ? 'Settled in Full' : 'Payment Received',
        headline: 'Thank You — Payment Confirmed',
        contactName: client.contactName,
        businessName: client.businessName,
        invoiceNo: params.invoiceNo,
        amountFormatted,
        bodyParagraphs: [
          `We have confirmed your payment of ${amountFormatted} ${invLabel} via ${params.mode.toUpperCase()}${params.reference ? ` (Ref: ${params.reference})` : ''}.`,
          params.isFullyPaid
            ? 'This invoice is now marked PAID in full and all scheduled payment reminders have stopped automatically.'
            : 'Your balance has been updated accordingly.',
        ],
        ctaLabel: 'Download Receipt in Portal',
        ctaUrl: portalUrl,
      });
      const res = await sendEmailViaProvider({
        to: client.email,
        subject,
        body: bodyText,
        html,
      });
      await db.insert(reminderDispatches).values({
        clientId: client.id,
        invoiceId: params.invoiceId,
        triggerType: 'payment_due',
        channel: 'email',
        dunningStage: 'payment_received',
        recipientName: client.contactName,
        recipientContact: client.email,
        subject,
        renderedBody: bodyText,
        dedupeKey,
        status: res.ok ? 'sent' : 'failed',
        deliveryMode: res.deliveryMode,
        providerMessageId: res.providerMessageId,
        errorMessage: res.errorMessage,
        sentAt: res.ok ? new Date() : null,
        createdByUserId: null,
      });
    }
  }

  // Send WhatsApp receipt only when Meta Cloud API template/cloud is configured (skip noisy unrequested wa.me drafts)
  const hasWhatsAppCloud = Boolean(
    process.env.WHATSAPP_CLOUD_TOKEN?.trim() && process.env.WHATSAPP_PHONE_NUMBER_ID?.trim(),
  );
  if (client.phone && hasWhatsAppCloud) {
    const dedupeKey = `receipt:${params.paymentId}:whatsapp`;
    const [existing] = await db
      .select({ id: reminderDispatches.id })
      .from(reminderDispatches)
      .where(eq(reminderDispatches.dedupeKey, dedupeKey))
      .limit(1);

    if (!existing) {
      const tplName = process.env.WHATSAPP_RECEIPT_TEMPLATE_NAME?.trim() || null;
      const res = await sendWhatsAppViaProvider({
        phone: client.phone,
        body: bodyText,
        metaTemplate: tplName
          ? {
              name: tplName,
              language: 'en',
              bodyParams: [client.contactName, amountFormatted, params.invoiceNo ?? 'Account'],
            }
          : null,
      });
      await db.insert(reminderDispatches).values({
        clientId: client.id,
        invoiceId: params.invoiceId,
        triggerType: 'payment_due',
        channel: 'whatsapp',
        dunningStage: 'payment_received',
        recipientName: client.contactName,
        recipientContact: client.phone,
        subject: null,
        renderedBody: bodyText,
        dedupeKey,
        status: res.ok ? 'sent' : 'failed',
        deliveryMode: res.deliveryMode,
        providerMessageId: res.providerMessageId,
        errorMessage: res.errorMessage,
        sentAt: res.ok ? new Date() : null,
        createdByUserId: null,
      });
    }
  }
}

export function buildInvoiceWhatsAppShareUrl(params: {
  phone: string;
  contactName: string;
  invoiceNo: string;
  amountFormatted: string;
  dueDate: string;
  payUrl: string;
}): string {
  const msg = `Hi ${params.contactName}, please find your BizmaticX Invoice ${params.invoiceNo} for ${params.amountFormatted} (due ${params.dueDate}). Pay online or submit UTR here: ${params.payUrl}`;
  return buildWhatsAppDeepLink(params.phone, msg);
}

/**
 * Dispatches immediate Web Push / Android FCM voice alerts when an invoice is issued
 * or owner-approved. If the invoice due date has arrived (today or overdue) and
 * client auto-reminders are active, immediately plays/sends the payment-due voice cue.
 */
export async function dispatchIssuedInvoiceNotification(
  db: AppDatabase,
  params: {
    invoiceId: string;
    invoiceNo: string;
    clientId: string;
    status: string;
    dueDate: string;
    outstandingPaise: number;
    actorUserId?: string | null;
  },
): Promise<{ pushSentCount: number; voiceTriggered: boolean }> {
  if (!['issued', 'partially_paid'].includes(params.status) || params.outstandingPaise <= 0) {
    return { pushSentCount: 0, voiceTriggered: false };
  }

  const [client] = await db.select().from(clients).where(eq(clients.id, params.clientId)).limit(1);
  if (!client || client.status !== 'active') {
    return { pushSentCount: 0, voiceTriggered: false };
  }

  const clientUserIds = await resolveClientPortalUserIds(db, client.id);
  if (clientUserIds.length === 0) {
    return { pushSentCount: 0, voiceTriggered: false };
  }

  const todayIst = getIstTodayIso();
  const daysFromDue = diffDaysFromDue(todayIst, params.dueDate);
  const remindersPaused =
    !client.autoRemindersEnabled ||
    client.reminderMode === 'paused' ||
    Boolean(client.remindersPausedUntil && client.remindersPausedUntil >= todayIst);

  const isDueNow = daysFromDue >= 0;
  const triggerVoiceAlert = isDueNow && !remindersPaused;
  const payToken = await getOrCreateInvoicePayToken(db, params.invoiceId, client.id);
  const amountFormatted = formatInrFromPaise(params.outstandingPaise);

  const pushRes = await sendWebPushToUsers(db, clientUserIds, {
    title: triggerVoiceAlert
      ? `Payment Due: ${params.invoiceNo}`
      : `New Invoice ${params.invoiceNo}`,
    body: triggerVoiceAlert
      ? `Balance ${amountFormatted} (due ${params.dueDate}). It's time to pay BizmaticX — tap to pay now.`
      : `Invoice ${params.invoiceNo} for ${amountFormatted} is due on ${params.dueDate}.`,
    url: `/pay/${payToken}`,
    tag: triggerVoiceAlert ? `due-now-${params.invoiceId}` : `issued-${params.invoiceId}`,
    soundCue: triggerVoiceAlert ? 'payment' : 'chime',
    voiceCue: triggerVoiceAlert ? 'payment_due' : undefined,
  });

  if (triggerVoiceAlert) {
    await recordAuditLog(db, {
      actorUserId: params.actorUserId ?? null,
      action: 'dunning.issued_due_voice_dispatched',
      entityType: 'invoice',
      entityId: params.invoiceId,
      afterJson: {
        invoiceNo: params.invoiceNo,
        dueDate: params.dueDate,
        todayIst,
        pushSent: pushRes.sent,
      },
    }).catch(() => {});
  }

  return { pushSentCount: pushRes.sent, voiceTriggered: triggerVoiceAlert };
}

/**
 * Triggers an immediate manual payment voice alert from Super Admin to all active
 * portal logins and registered devices (Web Push + Android FCM voice channel) for a client.
 */
export async function sendManualClientVoiceAlert(
  db: AppDatabase,
  params: {
    clientId: string;
    actorUserId: string;
  },
): Promise<{
  clientId: string;
  businessName: string;
  clientUsersCount: number;
  pushSentCount: number;
  outstandingPaise: number;
}> {
  const [client] = await db.select().from(clients).where(eq(clients.id, params.clientId)).limit(1);
  if (!client) {
    throw new AppError(404, 'NOT_FOUND', 'Client not found');
  }

  const clientUserIds = await resolveClientPortalUserIds(db, client.id);
  if (clientUserIds.length === 0) {
    throw new AppError(
      422,
      'VALIDATION_ERROR',
      `No active client portal login found for ${client.businessName}. Create a client user login first.`,
    );
  }

  const openInvoices = await db
    .select({
      id: invoices.id,
      invoiceNo: invoices.invoiceNo,
      outstandingPaise: invoices.outstandingPaise,
    })
    .from(invoices)
    .where(and(eq(invoices.clientId, client.id), inArray(invoices.status, ['issued', 'partially_paid'])))
    .orderBy(asc(invoices.dueDate));

  const totalOutstandingPaise = openInvoices.reduce(
    (sum, inv) => sum + Math.max(0, inv.outstandingPaise),
    0,
  );
  const earliestOpen = openInvoices.find((inv) => inv.outstandingPaise > 0) ?? null;

  let targetUrl = '/my-payments';
  if (earliestOpen) {
    const payToken = await getOrCreateInvoicePayToken(db, earliestOpen.id, client.id);
    targetUrl = `/pay/${payToken}`;
  }

  const amountLabel =
    totalOutstandingPaise > 0 ? ` (${formatInrFromPaise(totalOutstandingPaise)} due)` : '';
  const title = earliestOpen
    ? `Payment Alert: ${earliestOpen.invoiceNo}`
    : `Payment Alert: ${client.businessName}`;
  const body = `BizmaticX ke payment ka time ho chuka hai${amountLabel}. Kripya payment poora karein.`;

  await db.insert(notifications).values(
    clientUserIds.map((uid) => ({
      userId: uid,
      type: 'payment_due',
      title,
      body,
    })),
  );

  const pushRes = await sendWebPushToUsers(db, clientUserIds, {
    title,
    body,
    url: targetUrl,
    tag: `manual-voice-${client.id}-${Date.now()}`,
    soundCue: 'payment',
    voiceCue: 'payment_due',
  });

  await recordAuditLog(db, {
    actorUserId: params.actorUserId,
    action: 'client.manual_voice_alert',
    entityType: 'client',
    entityId: client.id,
    afterJson: {
      businessName: client.businessName,
      clientUsersCount: clientUserIds.length,
      pushSentCount: pushRes.sent,
      outstandingPaise: totalOutstandingPaise,
      targetUrl,
    },
  });

  return {
    clientId: client.id,
    businessName: client.businessName,
    clientUsersCount: clientUserIds.length,
    pushSentCount: pushRes.sent,
    outstandingPaise: totalOutstandingPaise,
  };
}
