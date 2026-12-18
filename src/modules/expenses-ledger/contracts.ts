import type { AuthContext } from '@/modules/identity-access/types';
import type { ExpenseCategory, ExpenseRecord } from './types';

export type {
  ExpenseApprovalStatus,
  ExpenseCategory,
  ExpenseRecord,
  ExpenseScope,
  RecurrenceInterval,
} from './types';

export interface ExpenseSummaryMetrics {
  overheadPaidPaise: number;
  overheadApprovedPendingPayPaise: number;
  clientReimbursablePaidPaise: number;
  clientIncludedAdSpendPaidPaise: number;
  byCategoryPaise: Record<ExpenseCategory, number>;
}

/** Public boundary exported by Module 4 (`expenses-ledger`) for Module 6 (`dashboards-reports`). */
export interface ExpensesLedgerBoundary {
  getExpenseSummary(
    ctx: AuthContext,
    range?: { fromDate?: string; toDate?: string },
  ): Promise<ExpenseSummaryMetrics>;
  listExpenses(
    ctx: AuthContext,
    filters?: { category?: ExpenseCategory },
  ): Promise<ExpenseRecord[]>;
}
