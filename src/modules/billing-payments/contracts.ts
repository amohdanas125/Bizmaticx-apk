import type { AuthContext } from '@/modules/identity-access/types';
import type {
  AgingReport,
  CreditNoteRecord,
  InvoiceWithItems,
  PaymentRecord,
} from './types';

export type {
  AgingBucketKey,
  AgingBucketSummary,
  AgingReport,
  CreditNoteApprovalStatus,
  CreditNoteEntryType,
  CreditNoteRecord,
  InvoiceLineItemRecord,
  InvoiceLineItemType,
  InvoiceStatus,
  InvoiceWithItems,
  PaymentMode,
  PaymentRecord,
  PaymentStatus,
} from './types';

export interface BillingSummaryMetrics {
  billedPaise: number;
  collectedPaise: number;
  outstandingPaise: number;
  adBudgetIncludedPaise: number;
  reimbursableBilledPaise: number;
  refundedPaise: number;
}

export interface ClientBillingOverview {
  invoices: InvoiceWithItems[];
  payments: PaymentRecord[];
  creditNotes: CreditNoteRecord[];
  totalBilledPaise: number;
  totalPaidPaise: number;
  totalCreditedPaise: number;
  outstandingPaise: number;
  nextDueDate: string | null;
}

/** Public boundary exported by Module 3 (`billing-payments`) for downstream modules. */
export interface BillingPaymentsBoundary {
  getBillingSummary(
    ctx: AuthContext,
    range?: { fromDate?: string; toDate?: string },
  ): Promise<BillingSummaryMetrics>;
  getClientBillingOverview(
    ctx: AuthContext,
    clientId: string,
  ): Promise<ClientBillingOverview>;
  getAgingReport(ctx: AuthContext, asOfIstDate?: string): Promise<AgingReport>;
}
