import type { AgingReport } from '@/modules/billing-payments/types';
import type { ExpenseCategory } from '@/modules/expenses-ledger/types';
import type { WorkSummaryMetrics } from '@/modules/work-storage/contracts';

export const REPORT_EXPORT_FORMATS = ['csv', 'pdf'] as const;
export type ReportExportFormat = (typeof REPORT_EXPORT_FORMATS)[number];

export const REPORT_EXPORT_DATASETS = ['summary', 'clients'] as const;
export type ReportExportDataset = (typeof REPORT_EXPORT_DATASETS)[number];

export interface DateRangeFilter {
  fromDate: string;
  toDate: string;
}

export interface CashFlowSummary {
  cashInflowPaise: number;
  cashOutflowPaise: number;
  netCashFlowPaise: number;
  refundsOutflowPaise: number;
}

export interface AgencyFinancialReport {
  accountingBasis: 'received_cash_basis';
  range: DateRangeFilter;
  includesSalaries: boolean;
  billedPaise: number;
  collectedPaise: number;
  refundedInRangePaise: number;
  netCollectedPaise: number;
  liveOutstandingPaise: number;
  adBudgetIncludedPaise: number;
  reimbursableBilledPaise: number;
  overheadPaidPaise: number;
  overheadApprovedPendingPayPaise: number;
  clientReimbursablePaidPaise: number;
  clientIncludedAdSpendPaidPaise: number;
  estimatedOperatingProfitPaise: number;
  cashFlow: CashFlowSummary;
  expenseByCategoryPaise: Record<ExpenseCategory, number>;
  aging: AgingReport;
  workSummary: WorkSummaryMetrics;
}

export interface ClientProfitabilityRow {
  clientId: string;
  businessName: string;
  status: string;
  activePackageName: string | null;
  agreedPackageValuePaise: number;
  billedPaise: number;
  collectedPaise: number;
  refundedPaise: number;
  liveOutstandingPaise: number;
  clientIncludedAdSpendPaidPaise: number;
  clientReimbursablePaidPaise: number;
  directCostPaidPaise: number;
  netContributionReceivedBasisPaise: number;
  activeWorkItemsCount: number;
  deliveredOrPublishedInRangeCount: number;
}

export interface ClientMonthlyReport {
  month: string;
  range: DateRangeFilter;
  client: {
    id: string;
    businessName: string;
    contactName: string;
  };
  activeContract: {
    packageName: string;
    displayStatus: string;
    startDate: string;
    endDate: string;
    agreedPricePaise: number;
    netPricePaise: number;
    includedAdBudgetPaise: number;
    deliverables: {
      serviceName: string;
      quantity: number | null;
      period: string;
      usageCount: number;
    }[];
  } | null;
  workMetrics: {
    totalActiveProjects: number;
    inProgressCount: number;
    awaitingReviewCount: number;
    approvedCount: number;
    deliveredOrPublishedInMonthCount: number;
  };
  workItemsInMonth: {
    id: string;
    title: string;
    contentType: string;
    stage: string;
    revisionCount: number;
    dueDate: string | null;
    publishDate: string | null;
  }[];
  billingMetrics: {
    billedInMonthPaise: number;
    paidInMonthPaise: number;
    creditedOrRefundedInMonthPaise: number;
    totalLiveOutstandingPaise: number;
    nextDueDate: string | null;
  };
}
