import { z } from 'zod';
import {
  CREDIT_NOTE_ENTRY_TYPES,
  INVOICE_LINE_ITEM_TYPES,
  PAYMENT_MODES,
} from './types';

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format');

export const InvoiceLineItemSchema = z.object({
  description: z.string().trim().min(2, 'Line item description is required').max(200),
  itemType: z.enum(INVOICE_LINE_ITEM_TYPES).default('package_fee'),
  quantity: z.number().int().min(1).max(10000).default(1),
  unitPricePaise: z.number().int().min(0),
});

export const CreateInvoiceSchema = z.object({
  clientId: z.string().uuid('Valid clientId is required'),
  contractId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
  issueDate: IsoDateSchema,
  dueDate: IsoDateSchema,
  discountPaise: z.number().int().min(0).default(0),
  saveAsDraft: z.boolean().default(false),
  notes: z.union([z.string().trim().max(1000), z.null()]).optional(),
  lineItems: z.array(InvoiceLineItemSchema).min(1, 'At least one line item is required').max(50),
});

export const InvoiceApprovalSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.union([z.string().trim().max(500), z.null()]).optional(),
});

export const CancelInvoiceSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason is required').max(500),
});

export const RecordPaymentSchema = z.object({
  clientId: z.string().uuid('Valid clientId is required'),
  invoiceId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
  amountPaise: z.number().int().min(1, 'Payment amount must be positive'),
  paidAt: IsoDateSchema,
  mode: z.enum(PAYMENT_MODES),
  reference: z.union([z.string().trim().max(120), z.null()]).optional(),
  proofStorageKey: z.union([z.string().trim().max(300), z.null()]).optional(),
  proofFilename: z.union([z.string().trim().max(200), z.null()]).optional(),
  proofMimeType: z.union([z.string().trim().max(100), z.null()]).optional(),
  notes: z.union([z.string().trim().max(1000), z.null()]).optional(),
});

export const CreateCreditNoteSchema = z.object({
  clientId: z.string().uuid('Valid clientId is required'),
  invoiceId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
  paymentId: z.union([z.string().uuid(), z.literal(''), z.null()]).optional(),
  entryType: z.enum(CREDIT_NOTE_ENTRY_TYPES),
  amountPaise: z.number().int().min(1, 'Adjustment amount must be positive'),
  reason: z.string().trim().min(3, 'Reason is required').max(500),
});

export const CreditNoteApprovalSchema = z.object({
  decision: z.enum(['approve', 'reject']),
});

export const UpdateInvoiceReminderSettingsSchema = z.object({
  autoRemindersPaused: z.boolean().optional(),
  remindersPausedUntil: z.union([IsoDateSchema, z.literal(''), z.null()]).optional(),
  remindersPauseReason: z.union([z.string().trim().max(300), z.null()]).optional(),
});

export const SubmitPublicProofSchema = z.object({
  amountPaise: z.number().int().min(1, 'Payment amount must be positive'),
  mode: z.enum(['upi', 'bank_transfer']),
  reference: z.string().trim().min(4, 'UTR / transaction reference is required').max(120),
  paidAt: IsoDateSchema,
  proofStorageKey: z.union([z.string().trim().max(300), z.literal(''), z.null()]).optional(),
  proofFilename: z.union([z.string().trim().max(200), z.literal(''), z.null()]).optional(),
  proofMimeType: z.union([z.string().trim().max(100), z.literal(''), z.null()]).optional(),
  notes: z.union([z.string().trim().max(500), z.literal(''), z.null()]).optional(),
});

export const ReviewProofSubmissionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.union([z.string().trim().max(300), z.null()]).optional(),
});
