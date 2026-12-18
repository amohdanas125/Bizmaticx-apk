export const INVOICE_STATUSES = [
  'draft',
  'pending_owner_approval',
  'issued',
  'partially_paid',
  'paid',
  'cancelled',
  'refunded',
] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const INVOICE_LINE_ITEM_TYPES = [
  'package_fee',
  'ad_budget_passthrough',
  'extra_ad_setup',
  'add_on',
  'reimbursement',
] as const;
export type InvoiceLineItemType = (typeof INVOICE_LINE_ITEM_TYPES)[number];

export const PAYMENT_MODES = ['upi', 'bank_transfer', 'cash', 'card', 'gateway'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const PAYMENT_STATUSES = ['recorded', 'refunded', 'failed', 'voided'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const CREDIT_NOTE_ENTRY_TYPES = ['credit_note', 'refund', 'adjustment'] as const;
export type CreditNoteEntryType = (typeof CREDIT_NOTE_ENTRY_TYPES)[number];

export const CREDIT_NOTE_APPROVAL_STATUSES = [
  'pending_owner_approval',
  'approved',
  'rejected',
] as const;
export type CreditNoteApprovalStatus = (typeof CREDIT_NOTE_APPROVAL_STATUSES)[number];

export type AgingBucketKey = 'not_due' | 'days_1_30' | 'days_31_60' | 'days_60_plus';

export interface InvoiceLineItemRecord {
  id: string;
  invoiceId: string;
  description: string;
  itemType: InvoiceLineItemType;
  quantity: number;
  unitPricePaise: number;
  amountPaise: number;
}

export interface InvoiceWithItems {
  id: string;
  clientId: string;
  clientName?: string;
  contractId: string | null;
  invoiceNo: string;
  issueDate: string;
  dueDate: string;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  totalPaise: number;
  includedAdBudgetPaise: number;
  paidPaise: number;
  creditedPaise: number;
  outstandingPaise: number;
  status: InvoiceStatus;
  notes: string | null;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: Date | null;
  autoRemindersPaused?: boolean;
  remindersPausedUntil?: string | null;
  remindersPauseReason?: string | null;
  dunningStage?: string | null;
  lastRemindedAt?: Date | null;
  cancelledReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  lineItems: InvoiceLineItemRecord[];
}

export interface InvoiceProofSubmissionRecord {
  id: string;
  invoiceId: string;
  invoiceNo?: string;
  clientId: string;
  clientName?: string;
  amountPaise: number;
  mode: PaymentMode;
  reference: string;
  paidAt: string;
  proofStorageKey: string | null;
  proofFilename: string | null;
  proofMimeType: string | null;
  notes: string | null;
  status: 'pending_review' | 'approved' | 'rejected';
  reviewedBy: string | null;
  reviewedAt: Date | null;
  rejectionReason: string | null;
  paymentId: string | null;
  createdAt: Date;
}

export interface PaymentRecord {
  id: string;
  clientId: string;
  clientName?: string;
  invoiceId: string | null;
  invoiceNo?: string | null;
  amountPaise: number;
  paidAt: string;
  mode: PaymentMode;
  reference: string | null;
  proofStorageKey: string | null;
  proofFilename: string | null;
  proofMimeType: string | null;
  status: PaymentStatus;
  notes: string | null;
  recordedBy: string;
  createdAt: Date;
}

export interface CreditNoteRecord {
  id: string;
  clientId: string;
  clientName?: string;
  invoiceId: string | null;
  invoiceNo?: string | null;
  paymentId: string | null;
  entryType: CreditNoteEntryType;
  amountPaise: number;
  reason: string;
  approvalStatus: CreditNoteApprovalStatus;
  requestedBy: string;
  approvedBy: string | null;
  approvedAt: Date | null;
  createdAt: Date;
}

export interface AgingBucketSummary {
  bucket: AgingBucketKey;
  label: string;
  invoiceCount: number;
  outstandingPaise: number;
}

export interface AgingReport {
  asOfIstDate: string;
  totalOutstandingPaise: number;
  buckets: AgingBucketSummary[];
  invoices: Array<{
    id: string;
    invoiceNo: string;
    clientId: string;
    clientName: string;
    dueDate: string;
    daysOverdue: number;
    bucket: AgingBucketKey;
    totalPaise: number;
    outstandingPaise: number;
    status: InvoiceStatus;
  }>;
}
