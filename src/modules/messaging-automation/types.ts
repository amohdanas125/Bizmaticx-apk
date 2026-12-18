export const REMINDER_TRIGGER_TYPES = [
  'payment_due',
  'package_expiring',
  'shoot_reminder',
  'work_review',
  'custom',
] as const;
export type ReminderTriggerType = (typeof REMINDER_TRIGGER_TYPES)[number];

export const REMINDER_CHANNELS = ['whatsapp', 'email'] as const;
export type ReminderChannel = (typeof REMINDER_CHANNELS)[number];

export const REMINDER_DISPATCH_STATUSES = ['draft', 'sent', 'failed', 'cancelled'] as const;
export type ReminderDispatchStatus = (typeof REMINDER_DISPATCH_STATUSES)[number];

export interface MessageTemplateRecord {
  id: string;
  name: string;
  triggerType: ReminderTriggerType;
  channel: ReminderChannel;
  dunningStage: string | null;
  metaTemplateName: string | null;
  metaTemplateLanguage: string;
  subject: string | null;
  bodyTemplate: string;
  isActive: boolean;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReminderDispatchRecord {
  id: string;
  clientId: string;
  clientName: string;
  invoiceId: string | null;
  templateId: string | null;
  triggerType: ReminderTriggerType;
  channel: ReminderChannel;
  dunningStage: string | null;
  recipientName: string;
  recipientContact: string;
  subject: string | null;
  renderedBody: string;
  dedupeKey: string | null;
  status: ReminderDispatchStatus;
  deliveryMode: string | null;
  providerMessageId: string | null;
  errorMessage: string | null;
  reviewedByUserId: string | null;
  sentAt: Date | null;
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
  waMeUrl: string | null;
}

export interface DunningRunSummary {
  istDate: string;
  withinBusinessHours: boolean;
  skippedOutsideHours: boolean;
  evaluatedInvoicesCount: number;
  sentCount: number;
  draftedCount: number;
  skippedPausedCount: number;
  skippedPendingProofCount: number;
  skippedNotDueYetCount: number;
  skippedAlreadyDispatchedCount: number;
  failedCount: number;
  pushSentCount: number;
  details: {
    invoiceId: string;
    invoiceNo: string;
    clientName: string;
    stage: string | null;
    outcome:
      | 'sent'
      | 'drafted'
      | 'failed'
      | 'paused'
      | 'pending_proof'
      | 'not_due_yet'
      | 'already_dispatched';
  }[];
}

export interface GenerateDraftsSummary {
  createdCount: number;
  skippedDuplicateCount: number;
  drafts: ReminderDispatchRecord[];
}
