import {
  bigint,
  boolean,
  date,
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { paymentModeEnum } from './billing-payments';
import { clientContracts, clients } from './clients-packages';
import { users } from './identity';

export const expenseCategoryEnum = pgEnum('expense_category', [
  'salaries',
  'freelancers',
  'camera_shoot',
  'travel',
  'software',
  'rent',
  'internet',
  'equipment',
  'advertising',
  'taxes',
  'other',
]);

export const expenseScopeEnum = pgEnum('expense_scope', [
  'company_overhead',
  'client_reimbursable',
  'client_included_ad_spend',
]);

export const expenseApprovalStatusEnum = pgEnum('expense_approval_status', [
  'draft',
  'submitted',
  'approved',
  'paid',
  'rejected',
]);

export const recurrenceIntervalEnum = pgEnum('recurrence_interval', [
  'monthly',
  'quarterly',
  'yearly',
]);

export const expenses = pgTable(
  'expenses',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    category: expenseCategoryEnum('category').notNull(),
    expenseScope: expenseScopeEnum('expense_scope').notNull().default('company_overhead'),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    expenseDate: date('expense_date', { mode: 'string' }).notNull(),
    paidTo: text('paid_to').notNull(),
    mode: paymentModeEnum('mode').notNull().default('upi'),
    reference: text('reference'),
    clientId: uuid('client_id').references(() => clients.id, { onDelete: 'restrict' }),
    contractId: uuid('contract_id').references(() => clientContracts.id, {
      onDelete: 'set null',
    }),
    projectTag: text('project_tag'),
    notes: text('notes'),
    receiptStorageKey: text('receipt_storage_key'),
    receiptFilename: text('receipt_filename'),
    receiptMimeType: text('receipt_mime_type'),
    isRecurring: boolean('is_recurring').notNull().default(false),
    recurrenceInterval: recurrenceIntervalEnum('recurrence_interval'),
    nextDueDate: date('next_due_date', { mode: 'string' }),
    approvalStatus: expenseApprovalStatusEnum('approval_status').notNull().default('draft'),
    rejectionReason: text('rejection_reason'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    paidBy: uuid('paid_by').references(() => users.id, { onDelete: 'set null' }),
    paidAt: date('paid_at', { mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('expenses_category_idx').on(table.category),
    index('expenses_scope_idx').on(table.expenseScope),
    index('expenses_status_idx').on(table.approvalStatus),
    index('expenses_date_idx').on(table.expenseDate),
    index('expenses_client_idx').on(table.clientId),
  ],
);
