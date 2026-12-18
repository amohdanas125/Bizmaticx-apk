import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { clients } from './clients-packages';
import { invoices } from './billing-payments';
import { users } from './identity';

export const reminderTriggerEnum = pgEnum('reminder_trigger_type', [
  'payment_due',
  'package_expiring',
  'shoot_reminder',
  'work_review',
  'custom',
]);

export const reminderChannelEnum = pgEnum('reminder_channel', ['whatsapp', 'email']);

export const reminderDispatchStatusEnum = pgEnum('reminder_dispatch_status', [
  'draft',
  'sent',
  'failed',
  'cancelled',
]);

export const messageTemplates = pgTable('message_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  triggerType: reminderTriggerEnum('trigger_type').notNull(),
  channel: reminderChannelEnum('channel').notNull(),
  dunningStage: text('dunning_stage'),
  metaTemplateName: text('meta_template_name'),
  metaTemplateLanguage: text('meta_template_language').notNull().default('en'),
  subject: text('subject'),
  bodyTemplate: text('body_template').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const reminderDispatches = pgTable(
  'reminder_dispatches',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    templateId: uuid('template_id').references(() => messageTemplates.id, {
      onDelete: 'set null',
    }),
    triggerType: reminderTriggerEnum('trigger_type').notNull(),
    channel: reminderChannelEnum('channel').notNull(),
    dunningStage: text('dunning_stage'),
    recipientName: text('recipient_name').notNull(),
    recipientContact: text('recipient_contact').notNull(),
    subject: text('subject'),
    renderedBody: text('rendered_body').notNull(),
    dedupeKey: text('dedupe_key'),
    status: reminderDispatchStatusEnum('status').notNull().default('draft'),
    deliveryMode: text('delivery_mode'),
    providerMessageId: text('provider_message_id'),
    errorMessage: text('error_message'),
    reviewedByUserId: uuid('reviewed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    createdByUserId: uuid('created_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('reminder_dispatches_client_idx').on(table.clientId),
    index('reminder_dispatches_invoice_idx').on(table.invoiceId),
    index('reminder_dispatches_status_idx').on(table.status),
    index('reminder_dispatches_trigger_idx').on(table.triggerType),
    uniqueIndex('reminder_dispatches_dedupe_uq')
      .on(table.dedupeKey)
      .where(sql`${table.dedupeKey} IS NOT NULL AND ${table.status} IN ('draft', 'sent')`),
  ],
);
