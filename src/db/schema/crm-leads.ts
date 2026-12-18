import {
  bigint,
  date,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { clients } from './clients-packages';
import { users } from './identity';

export const leadStageEnum = pgEnum('lead_stage', [
  'new',
  'contacted',
  'meeting',
  'proposal_sent',
  'negotiation',
  'won',
  'lost',
]);

export const leadActivityTypeEnum = pgEnum('lead_activity_type', [
  'note',
  'call',
  'meeting',
  'stage_change',
  'converted',
]);

export const leads = pgTable(
  'leads',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessName: text('business_name').notNull(),
    contactName: text('contact_name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    source: text('source').notNull().default('Manual'),
    stage: leadStageEnum('stage').notNull().default('new'),
    followUpDate: date('follow_up_date', { mode: 'string' }),
    estimatedValuePaise: bigint('estimated_value_paise', { mode: 'number' }).notNull().default(0),
    notes: text('notes'),
    lostReason: text('lost_reason'),
    assignedToUserId: uuid('assigned_to_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    convertedClientId: uuid('converted_client_id').references(() => clients.id, {
      onDelete: 'set null',
    }),
    convertedAt: timestamp('converted_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('leads_stage_idx').on(table.stage),
    index('leads_follow_up_idx').on(table.followUpDate),
    index('leads_assigned_to_idx').on(table.assignedToUserId),
  ],
);

export const leadActivities = pgTable(
  'lead_activities',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    leadId: uuid('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    activityType: leadActivityTypeEnum('activity_type').notNull().default('note'),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('lead_activities_lead_idx').on(table.leadId)],
);
