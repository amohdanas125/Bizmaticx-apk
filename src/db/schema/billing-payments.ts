import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { users } from './identity';
import { clientContracts, clients } from './clients-packages';

export const invoiceStatusEnum = pgEnum('invoice_status', [
  'draft',
  'pending_owner_approval',
  'issued',
  'partially_paid',
  'paid',
  'cancelled',
  'refunded',
]);

export const invoiceLineItemTypeEnum = pgEnum('invoice_line_item_type', [
  'package_fee',
  'ad_budget_passthrough',
  'extra_ad_setup',
  'add_on',
  'reimbursement',
]);

export const paymentModeEnum = pgEnum('payment_mode', [
  'upi',
  'bank_transfer',
  'cash',
  'card',
  'gateway',
]);

export const paymentStatusEnum = pgEnum('payment_status', [
  'recorded',
  'refunded',
  'failed',
  'voided',
]);

export const creditNoteEntryTypeEnum = pgEnum('credit_note_entry_type', [
  'credit_note',
  'refund',
  'adjustment',
]);

export const creditNoteApprovalStatusEnum = pgEnum('credit_note_approval_status', [
  'pending_owner_approval',
  'approved',
  'rejected',
]);

export const invoiceSequences = pgTable('invoice_sequences', {
  prefixYear: text('prefix_year').primaryKey(),
  lastNumber: integer('last_number').notNull().default(0),
});

export const invoices = pgTable(
  'invoices',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    contractId: uuid('contract_id').references(() => clientContracts.id, {
      onDelete: 'set null',
    }),
    invoiceNo: text('invoice_no').notNull().unique(),
    issueDate: date('issue_date', { mode: 'string' }).notNull(),
    dueDate: date('due_date', { mode: 'string' }).notNull(),
    subtotalPaise: bigint('subtotal_paise', { mode: 'number' }).notNull(),
    discountPaise: bigint('discount_paise', { mode: 'number' }).notNull().default(0),
    taxPaise: bigint('tax_paise', { mode: 'number' }).notNull().default(0),
    totalPaise: bigint('total_paise', { mode: 'number' }).notNull(),
    includedAdBudgetPaise: bigint('included_ad_budget_paise', { mode: 'number' })
      .notNull()
      .default(0),
    paidPaise: bigint('paid_paise', { mode: 'number' }).notNull().default(0),
    creditedPaise: bigint('credited_paise', { mode: 'number' }).notNull().default(0),
    outstandingPaise: bigint('outstanding_paise', { mode: 'number' }).notNull(),
    status: invoiceStatusEnum('status').notNull(),
    notes: text('notes'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    autoRemindersPaused: boolean('auto_reminders_paused').notNull().default(false),
    remindersPausedUntil: date('reminders_paused_until', { mode: 'string' }),
    remindersPauseReason: text('reminders_pause_reason'),
    dunningStage: text('dunning_stage'),
    lastRemindedAt: timestamp('last_reminded_at', { withTimezone: true }),
    cancelledReason: text('cancelled_reason'),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('invoices_client_idx').on(table.clientId),
    index('invoices_status_idx').on(table.status),
    index('invoices_due_date_idx').on(table.dueDate),
  ],
);

export const invoiceLineItems = pgTable(
  'invoice_line_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    itemType: invoiceLineItemTypeEnum('item_type').notNull().default('package_fee'),
    quantity: integer('quantity').notNull().default(1),
    unitPricePaise: bigint('unit_price_paise', { mode: 'number' }).notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
  },
  (table) => [index('invoice_line_items_invoice_idx').on(table.invoiceId)],
);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    paidAt: date('paid_at', { mode: 'string' }).notNull(),
    mode: paymentModeEnum('mode').notNull(),
    reference: text('reference'),
    proofStorageKey: text('proof_storage_key'),
    proofFilename: text('proof_filename'),
    proofMimeType: text('proof_mime_type'),
    status: paymentStatusEnum('status').notNull().default('recorded'),
    notes: text('notes'),
    recordedBy: uuid('recorded_by')
      .notNull()
      .references(() => users.id),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payments_client_idx').on(table.clientId),
    index('payments_invoice_idx').on(table.invoiceId),
    uniqueIndex('payments_mode_reference_uq')
      .on(table.mode, table.reference)
      .where(sql`${table.reference} IS NOT NULL AND ${table.status} <> 'voided'`),
  ],
);

export const creditNotesRefunds = pgTable(
  'credit_notes_refunds',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'restrict' }),
    entryType: creditNoteEntryTypeEnum('entry_type').notNull(),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    reason: text('reason').notNull(),
    approvalStatus: creditNoteApprovalStatusEnum('approval_status').notNull(),
    requestedBy: uuid('requested_by')
      .notNull()
      .references(() => users.id),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('credit_notes_client_idx').on(table.clientId),
    index('credit_notes_approval_idx').on(table.approvalStatus),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('notifications_user_idx').on(table.userId)],
);

export const invoicePaymentLinks = pgTable(
  'invoice_payment_links',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    tokenEncrypted: text('token_encrypted').notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('invoice_payment_links_active_invoice_uq')
      .on(table.invoiceId)
      .where(sql`${table.revokedAt} IS NULL`),
    index('invoice_payment_links_client_idx').on(table.clientId),
  ],
);

export const invoiceProofSubmissions = pgTable(
  'invoice_proof_submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    mode: paymentModeEnum('mode').notNull().default('upi'),
    reference: text('reference').notNull(),
    paidAt: date('paid_at', { mode: 'string' }).notNull(),
    proofStorageKey: text('proof_storage_key'),
    proofFilename: text('proof_filename'),
    proofMimeType: text('proof_mime_type'),
    notes: text('notes'),
    status: text('status').notNull().default('pending_review'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    rejectionReason: text('rejection_reason'),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('invoice_proof_submissions_invoice_idx').on(table.invoiceId),
    index('invoice_proof_submissions_client_idx').on(table.clientId),
    index('invoice_proof_submissions_status_idx').on(table.status),
  ],
);
