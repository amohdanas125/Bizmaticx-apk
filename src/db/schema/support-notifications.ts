import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { clients } from './clients-packages';
import { users } from './identity';

export const supportCategoryEnum = pgEnum('support_category', [
  'deliverables',
  'billing',
  'shoot',
  'ads',
  'access',
  'general',
]);

export const supportPriorityEnum = pgEnum('support_priority', [
  'low',
  'medium',
  'high',
  'urgent',
]);

export const supportStatusEnum = pgEnum('support_status', [
  'open',
  'in_progress',
  'waiting_on_client',
  'resolved',
  'closed',
]);

export const supportTickets = pgTable(
  'support_tickets',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    category: supportCategoryEnum('category').notNull().default('general'),
    priority: supportPriorityEnum('priority').notNull().default('medium'),
    status: supportStatusEnum('status').notNull().default('open'),
    subject: text('subject').notNull(),
    description: text('description').notNull(),
    attachmentStorageKey: text('attachment_storage_key'),
    attachmentFilename: text('attachment_filename'),
    attachmentMimeType: text('attachment_mime_type'),
    assignedToUserId: uuid('assigned_to_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('support_tickets_client_idx').on(table.clientId),
    index('support_tickets_status_idx').on(table.status),
    index('support_tickets_assigned_idx').on(table.assignedToUserId),
  ],
);

export const supportTicketReplies = pgTable(
  'support_ticket_replies',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ticketId: uuid('ticket_id')
      .notNull()
      .references(() => supportTickets.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    isInternalNote: boolean('is_internal_note').notNull().default(false),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('support_ticket_replies_ticket_idx').on(table.ticketId)],
);

export const pushSubscriptions = pgTable(
  'push_subscriptions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    userAgent: text('user_agent'),
    soundEnabled: boolean('sound_enabled').notNull().default(true),
    failureCount: integer('failure_count').notNull().default(0),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('push_subscriptions_user_endpoint_uq').on(table.userId, table.endpoint),
    index('push_subscriptions_user_idx').on(table.userId),
  ],
);

export const fcmDeviceTokens = pgTable(
  'fcm_device_tokens',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    platform: text('platform').notNull().default('android'),
    deviceLabel: text('device_label'),
    soundEnabled: boolean('sound_enabled').notNull().default(true),
    failureCount: integer('failure_count').notNull().default(0),
    lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('fcm_device_tokens_user_token_uq').on(table.userId, table.token),
    index('fcm_device_tokens_user_idx').on(table.userId),
  ],
);
