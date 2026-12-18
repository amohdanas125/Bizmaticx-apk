import { z } from 'zod';
import { PAYMENT_MODES } from '@/modules/billing-payments/types';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_SCOPES,
  RECURRENCE_INTERVALS,
} from './types';

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format');

export const CreateExpenseSchema = z
  .object({
    category: z.enum(EXPENSE_CATEGORIES),
    expenseScope: z.enum(EXPENSE_SCOPES).default('company_overhead'),
    amountPaise: z.number().int().min(1, 'Expense amount must be positive'),
    expenseDate: IsoDateSchema,
    paidTo: z.string().trim().min(2, 'Vendor / payee name is required').max(140),
    mode: z.enum(PAYMENT_MODES).default('upi'),
    reference: z.union([z.string().trim().max(120), z.null()]).optional(),
    clientId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
    contractId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
    projectTag: z.union([z.string().trim().max(120), z.null()]).optional(),
    notes: z.union([z.string().trim().max(1000), z.null()]).optional(),
    receiptStorageKey: z.union([z.string().trim().max(300), z.null()]).optional(),
    receiptFilename: z.union([z.string().trim().max(200), z.null()]).optional(),
    receiptMimeType: z.union([z.string().trim().max(100), z.null()]).optional(),
    isRecurring: z.boolean().default(false),
    recurrenceInterval: z.enum(RECURRENCE_INTERVALS).nullable().optional(),
    nextDueDate: z.union([IsoDateSchema, z.literal(''), z.null()]).optional(),
    initialStatus: z.enum(['draft', 'submitted', 'approved', 'paid']).default('submitted'),
  })
  .superRefine((val, ctx) => {
    if (val.expenseScope !== 'company_overhead' && !val.clientId) {
      ctx.addIssue({
        code: 'custom',
        path: ['clientId'],
        message: 'Client selection is required for client reimbursable or bundled ad spend expenses',
      });
    }
    if (val.isRecurring && !val.recurrenceInterval) {
      ctx.addIssue({
        code: 'custom',
        path: ['recurrenceInterval'],
        message: 'Recurrence interval is required for recurring expenses',
      });
    }
  });

export const UpdateExpenseSchema = z.object({
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  expenseScope: z.enum(EXPENSE_SCOPES).optional(),
  amountPaise: z.number().int().min(1).optional(),
  expenseDate: IsoDateSchema.optional(),
  paidTo: z.string().trim().min(2).max(140).optional(),
  mode: z.enum(PAYMENT_MODES).optional(),
  reference: z.union([z.string().trim().max(120), z.null()]).optional(),
  clientId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
  projectTag: z.union([z.string().trim().max(120), z.null()]).optional(),
  notes: z.union([z.string().trim().max(1000), z.null()]).optional(),
  receiptStorageKey: z.union([z.string().trim().max(300), z.null()]).optional(),
  receiptFilename: z.union([z.string().trim().max(200), z.null()]).optional(),
  receiptMimeType: z.union([z.string().trim().max(100), z.null()]).optional(),
});

export const ExpenseApprovalSchema = z.object({
  decision: z.enum(['approve', 'mark_paid', 'reject']),
  paidAt: IsoDateSchema.optional(),
  reference: z.union([z.string().trim().max(120), z.null()]).optional(),
  rejectionReason: z.union([z.string().trim().max(500), z.null()]).optional(),
});
