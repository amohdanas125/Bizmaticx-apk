import type { PaymentMode } from '@/modules/billing-payments/types';

export const EXPENSE_CATEGORIES = [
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
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_SCOPES = [
  'company_overhead',
  'client_reimbursable',
  'client_included_ad_spend',
] as const;
export type ExpenseScope = (typeof EXPENSE_SCOPES)[number];

export const EXPENSE_APPROVAL_STATUSES = [
  'draft',
  'submitted',
  'approved',
  'paid',
  'rejected',
] as const;
export type ExpenseApprovalStatus = (typeof EXPENSE_APPROVAL_STATUSES)[number];

export const RECURRENCE_INTERVALS = ['monthly', 'quarterly', 'yearly'] as const;
export type RecurrenceInterval = (typeof RECURRENCE_INTERVALS)[number];

export interface ExpenseRecord {
  id: string;
  category: ExpenseCategory;
  expenseScope: ExpenseScope;
  amountPaise: number;
  expenseDate: string;
  paidTo: string;
  mode: PaymentMode;
  reference: string | null;
  clientId: string | null;
  clientName?: string | null;
  contractId: string | null;
  projectTag: string | null;
  notes: string | null;
  receiptStorageKey: string | null;
  receiptFilename: string | null;
  receiptMimeType: string | null;
  isRecurring: boolean;
  recurrenceInterval: RecurrenceInterval | null;
  nextDueDate: string | null;
  approvalStatus: ExpenseApprovalStatus;
  rejectionReason: string | null;
  createdBy: string;
  submittedAt: Date | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  paidBy: string | null;
  paidAt: string | null;
  createdAt: Date;
  updatedAt: Date;
}
