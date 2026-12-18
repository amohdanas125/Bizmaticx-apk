import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './identity';
import type {
  ClientReminderMode,
  PackageDeliverableTemplate,
  PendingContractPatch,
} from '@/modules/clients-packages/types';

export const clientStatusEnum = pgEnum('client_status', [
  'prospect',
  'active',
  'on_hold',
  'completed',
  'inactive',
]);

export const deliverablePeriodEnum = pgEnum('deliverable_period', [
  'monthly',
  'weekly',
  'total',
  'one_time',
]);

export const contractLifecycleStatusEnum = pgEnum('contract_lifecycle_status', [
  'active',
  'paused',
  'closed',
]);

export const contractApprovalStatusEnum = pgEnum('contract_approval_status', [
  'approved',
  'pending_owner_approval',
  'rejected',
]);

export const contractRequestTypeEnum = pgEnum('contract_request_type', [
  'renewal',
  'upgrade',
  'add_on',
  'change',
]);

export const contractRequestStatusEnum = pgEnum('contract_request_status', [
  'open',
  'approved',
  'rejected',
  'completed',
]);

export const clients = pgTable(
  'clients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    businessName: text('business_name').notNull(),
    contactName: text('contact_name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    billingAddress: text('billing_address'),
    gstin: text('gstin'),
    status: clientStatusEnum('status').notNull().default('active'),
    ownerUserId: uuid('owner_user_id').references(() => users.id, { onDelete: 'set null' }),
    notes: text('notes'),
    autoRemindersEnabled: boolean('auto_reminders_enabled').notNull().default(true),
    reminderMode: text('reminder_mode').$type<ClientReminderMode>().notNull().default('auto_send'),
    remindersPausedUntil: date('reminders_paused_until', { mode: 'string' }),
    remindersPauseReason: text('reminders_pause_reason'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('clients_status_idx').on(table.status),
    index('clients_owner_user_idx').on(table.ownerUserId),
  ],
);

export const packages = pgTable(
  'packages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    durationDays: integer('duration_days').notNull(),
    templatePricePaise: bigint('template_price_paise', { mode: 'number' }).notNull(),
    adManagementFeePaise: bigint('ad_management_fee_paise', { mode: 'number' })
      .notNull()
      .default(0),
    includedAdBudgetPaise: bigint('included_ad_budget_paise', { mode: 'number' })
      .notNull()
      .default(0),
    platformsJson: jsonb('platforms_json').$type<string[]>().notNull().default([]),
    defaultDeliverablesJson: jsonb('default_deliverables_json')
      .$type<PackageDeliverableTemplate[]>()
      .notNull()
      .default([]),
    exclusions: text('exclusions'),
    paymentSchedule: text('payment_schedule'),
    version: integer('version').notNull().default(1),
    active: boolean('active').notNull().default(true),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('packages_active_idx').on(table.active)],
);

export const clientContracts = pgTable(
  'client_contracts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    packageId: uuid('package_id').references(() => packages.id, { onDelete: 'set null' }),
    packageVersion: integer('package_version'),
    packageName: text('package_name').notNull(),
    agreedPricePaise: bigint('agreed_price_paise', { mode: 'number' }).notNull(),
    discountPaise: bigint('discount_paise', { mode: 'number' }).notNull().default(0),
    netPricePaise: bigint('net_price_paise', { mode: 'number' }).notNull(),
    adManagementFeePaise: bigint('ad_management_fee_paise', { mode: 'number' })
      .notNull()
      .default(0),
    includedAdBudgetPaise: bigint('included_ad_budget_paise', { mode: 'number' })
      .notNull()
      .default(0),
    durationDays: integer('duration_days').notNull(),
    startDate: date('start_date', { mode: 'string' }).notNull(),
    endDate: date('end_date', { mode: 'string' }).notNull(),
    renewalDate: date('renewal_date', { mode: 'string' }),
    platformsJson: jsonb('platforms_json').$type<string[]>().notNull().default([]),
    exclusions: text('exclusions'),
    paymentSchedule: text('payment_schedule'),
    agreementFileKey: text('agreement_file_key'),
    version: integer('version').notNull().default(1),
    lifecycleStatus: contractLifecycleStatusEnum('lifecycle_status').notNull().default('active'),
    approvalStatus: contractApprovalStatusEnum('approval_status').notNull(),
    pendingPatchJson: jsonb('pending_patch_json').$type<PendingContractPatch | null>(),
    statusReason: text('status_reason'),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('client_contracts_client_idx').on(table.clientId),
    index('client_contracts_approval_idx').on(table.approvalStatus),
    index('client_contracts_end_date_idx').on(table.endDate),
  ],
);

export const deliverables = pgTable(
  'deliverables',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => clientContracts.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    serviceName: text('service_name').notNull(),
    quantity: integer('quantity'),
    period: deliverablePeriodEnum('period').notNull().default('monthly'),
    usageCount: integer('usage_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('deliverables_contract_idx').on(table.contractId),
    index('deliverables_client_idx').on(table.clientId),
  ],
);

export const contractRequests = pgTable(
  'contract_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => clientContracts.id, { onDelete: 'cascade' }),
    requestedByUserId: uuid('requested_by_user_id')
      .notNull()
      .references(() => users.id),
    requestType: contractRequestTypeEnum('request_type').notNull(),
    details: text('details').notNull(),
    status: contractRequestStatusEnum('status').notNull().default('open'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNotes: text('review_notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('contract_requests_client_idx').on(table.clientId),
    index('contract_requests_status_idx').on(table.status),
  ],
);
