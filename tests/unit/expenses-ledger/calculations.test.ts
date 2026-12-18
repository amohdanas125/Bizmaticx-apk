import { describe, expect, it } from 'vitest';
import {
  computeNextRecurringDueDate,
  computeOperatingProfitReceivedBasis,
} from '@/modules/expenses-ledger/calculations';

describe('expenses-ledger/calculations', () => {
  it('advances recurring due dates cleanly without month-end overflow', () => {
    expect(computeNextRecurringDueDate('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(computeNextRecurringDueDate('2026-11-15', 'quarterly')).toBe('2027-02-15');
    expect(computeNextRecurringDueDate('2024-02-29', 'yearly')).toBe('2025-02-28');
    expect(computeNextRecurringDueDate('2026-12-01', 'monthly')).toBe('2027-01-01');
  });

  it('computes Received Cash Basis operating profit excluding client ad spend and reimbursable costs', () => {
    const result = computeOperatingProfitReceivedBasis({
      collectedPaise: 2_999_900,
      refundedPaise: 0,
      includedAdSpendPaidPaise: 500_000,
      overheadPaidPaise: 800_000,
    });

    expect(result.netCollectedPaise).toBe(2_999_900);
    expect(result.agencyIncomeAfterAdSpendPaise).toBe(2_499_900);
    expect(result.estimatedOperatingProfitPaise).toBe(1_699_900);
  });
});
