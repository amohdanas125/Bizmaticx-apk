import {
  boolean,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './identity';

export const automationRuleTypeEnum = pgEnum('automation_rule_type', [
  'invoice_overdue_digest',
  'package_expiry_alert',
  'lead_stale_followup',
  'task_overdue_digest',
]);

export const automationActionModeEnum = pgEnum('automation_action_mode', [
  'in_app_notification',
  'reminder_draft_and_notification',
]);

export const automationRules = pgTable('automation_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  ruleType: automationRuleTypeEnum('rule_type').notNull(),
  daysThreshold: integer('days_threshold').notNull().default(3),
  actionMode: automationActionModeEnum('action_mode')
    .notNull()
    .default('in_app_notification'),
  isActive: boolean('is_active').notNull().default(true),
  lastRunAt: timestamp('last_run_at', { withTimezone: true }),
  lastRunSummaryJson: jsonb('last_run_summary_json').$type<Record<string, unknown> | null>(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});
