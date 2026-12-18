import { AppError } from '@/lib/api-error';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type RecurrenceInterval,
} from './types';

function daysInMonthUtc(year: number, monthIndexZero: number): number {
  return new Date(Date.UTC(year, monthIndexZero + 1, 0)).getUTCDate();
}

/** Advances an ISO YYYY-MM-DD date by monthly/quarterly/yearly interval without overflow bugs. */
export function computeNextRecurringDueDate(
  currentIso: string,
  interval: RecurrenceInterval,
): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(currentIso);
  if (!m) {
    throw new AppError(422, 'VALIDATION_ERROR', `Invalid YYYY-MM-DD date: ${currentIso}`);
  }
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);

  const addMonths = interval === 'monthly' ? 1 : interval === 'quarterly' ? 3 : 12;
  const totalMonths = year * 12 + monthIdx + addMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIdx = totalMonths % 12;
  const clampedDay = Math.min(day, daysInMonthUtc(targetYear, targetMonthIdx));

  return `${String(targetYear).padStart(4, '0')}-${String(targetMonthIdx + 1).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`;
}

export function emptyCategoryTotals(): Record<ExpenseCategory, number> {
  return Object.fromEntries(EXPENSE_CATEGORIES.map((cat) => [cat, 0])) as Record<
    ExpenseCategory,
    number
  >;
}

/**
 * Computes estimated operating profit on the Received (Cash) Basis:
 * Net Collected - Bundled Client Ad Spend Paid - Company Overhead Paid.
 * Reimbursable client expenses are tracked separately and excluded from overhead profit loss.
 */
export function computeOperatingProfitReceivedBasis(params: {
  collectedPaise: number;
  refundedPaise: number;
  includedAdSpendPaidPaise: number;
  overheadPaidPaise: number;
}) {
  const netCollectedPaise = params.collectedPaise - params.refundedPaise;
  const agencyIncomeAfterAdSpendPaise = netCollectedPaise - params.includedAdSpendPaidPaise;
  const estimatedOperatingProfitPaise =
    agencyIncomeAfterAdSpendPaise - params.overheadPaidPaise;

  return {
    netCollectedPaise,
    agencyIncomeAfterAdSpendPaise,
    estimatedOperatingProfitPaise,
  };
}
