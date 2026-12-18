import {
  boolean,
  date,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  ShootShotItem,
  TaskChecklistItem,
  TaskTemplateItem,
} from '@/modules/operations-shoots/types';
import { clients } from './clients-packages';
import { users } from './identity';
import { projects, workItems } from './work-storage';

export const taskPriorityEnum = pgEnum('task_priority', ['low', 'medium', 'high', 'urgent']);

export const taskStatusEnum = pgEnum('task_status', [
  'todo',
  'in_progress',
  'in_review',
  'blocked',
  'done',
]);

export const shootStatusEnum = pgEnum('shoot_status', [
  'scheduled',
  'confirmed',
  'completed',
  'rescheduled',
  'cancelled',
]);

export const taskTemplates = pgTable('task_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  description: text('description'),
  defaultTasksJson: jsonb('default_tasks_json')
    .$type<TaskTemplateItem[]>()
    .notNull()
    .default([]),
  active: boolean('active').notNull().default(true),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const tasks = pgTable(
  'tasks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    workItemId: uuid('work_item_id').references(() => workItems.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    priority: taskPriorityEnum('priority').notNull().default('medium'),
    status: taskStatusEnum('status').notNull().default('todo'),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    assignedUserId: uuid('assigned_user_id').references(() => users.id, { onDelete: 'set null' }),
    checklistJson: jsonb('checklist_json')
      .$type<TaskChecklistItem[]>()
      .notNull()
      .default([]),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('tasks_client_idx').on(table.clientId),
    index('tasks_project_idx').on(table.projectId),
    index('tasks_assigned_user_idx').on(table.assignedUserId),
    index('tasks_due_date_idx').on(table.dueDate),
    index('tasks_status_idx').on(table.status),
  ],
);

export const shoots = pgTable(
  'shoots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    shootDate: date('shoot_date', { mode: 'string' }).notNull(),
    shootTime: text('shoot_time').notNull().default('10:00'),
    location: text('location').notNull(),
    crewUserIdsJson: jsonb('crew_user_ids_json').$type<string[]>().notNull().default([]),
    shotListJson: jsonb('shot_list_json').$type<ShootShotItem[]>().notNull().default([]),
    status: shootStatusEnum('status').notNull().default('scheduled'),
    clientConfirmed: boolean('client_confirmed').notNull().default(false),
    clientConfirmedAt: timestamp('client_confirmed_at', { withTimezone: true }),
    clientConfirmedByUserId: uuid('client_confirmed_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('shoots_client_idx').on(table.clientId),
    index('shoots_date_idx').on(table.shootDate),
    index('shoots_status_idx').on(table.status),
  ],
);
