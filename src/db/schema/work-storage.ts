import {
  bigint,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { clientContracts, clients, deliverables } from './clients-packages';
import { users } from './identity';

export const projectStatusEnum = pgEnum('project_status', [
  'active',
  'on_hold',
  'completed',
  'archived',
]);

export const workContentTypeEnum = pgEnum('work_content_type', [
  'reel',
  'poster',
  'story',
  'shoot',
  'ad_creative',
  'other',
]);

export const workStageEnum = pgEnum('work_stage', [
  'brief_received',
  'shoot_planned',
  'shot',
  'editing',
  'review',
  'changes',
  'approved',
  'delivered',
  'published',
]);

export const workCommentTypeEnum = pgEnum('work_comment_type', [
  'note',
  'revision_request',
  'approval',
]);

export const fileFolderEnum = pgEnum('file_folder', [
  'brand_assets',
  'reels',
  'creatives',
  'reports',
  'invoices',
  'agreements',
]);

export const fileVisibilityEnum = pgEnum('file_visibility', [
  'client_visible',
  'internal_only',
]);

export const projects = pgTable(
  'projects',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    contractId: uuid('contract_id').references(() => clientContracts.id, {
      onDelete: 'set null',
    }),
    name: text('name').notNull(),
    description: text('description'),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }),
    status: projectStatusEnum('status').notNull().default('active'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('projects_client_idx').on(table.clientId),
    index('projects_status_idx').on(table.status),
    index('projects_contract_idx').on(table.contractId),
  ],
);

export const workItems = pgTable(
  'work_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    projectId: uuid('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    deliverableId: uuid('deliverable_id').references(() => deliverables.id, {
      onDelete: 'set null',
    }),
    title: text('title').notNull(),
    platform: text('platform'),
    contentType: workContentTypeEnum('content_type').notNull().default('reel'),
    stage: workStageEnum('stage').notNull().default('brief_received'),
    plannedShootDate: date('planned_shoot_date', { mode: 'string' }),
    draftReviewDate: date('draft_review_date', { mode: 'string' }),
    dueDate: date('due_date', { mode: 'string' }),
    publishDate: date('publish_date', { mode: 'string' }),
    assignedUserId: uuid('assigned_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    revisionCount: integer('revision_count').notNull().default(0),
    approvedByUserId: uuid('approved_by_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    externalPreviewUrl: text('external_preview_url'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('work_items_project_idx').on(table.projectId),
    index('work_items_client_idx').on(table.clientId),
    index('work_items_stage_idx').on(table.stage),
    index('work_items_assigned_user_idx').on(table.assignedUserId),
  ],
);

export const workComments = pgTable(
  'work_comments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    workItemId: uuid('work_item_id')
      .notNull()
      .references(() => workItems.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    authorUserId: uuid('author_user_id')
      .notNull()
      .references(() => users.id),
    commentType: workCommentTypeEnum('comment_type').notNull().default('note'),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('work_comments_item_idx').on(table.workItemId),
    index('work_comments_client_idx').on(table.clientId),
  ],
);

export const files = pgTable(
  'files',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
    workItemId: uuid('work_item_id').references(() => workItems.id, {
      onDelete: 'set null',
    }),
    folder: fileFolderEnum('folder').notNull(),
    filename: text('filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
    storageKey: text('storage_key').notNull().unique(),
    visibility: fileVisibilityEnum('visibility').notNull().default('client_visible'),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('files_client_folder_idx').on(table.clientId, table.folder),
    index('files_work_item_idx').on(table.workItemId),
    index('files_project_idx').on(table.projectId),
  ],
);
