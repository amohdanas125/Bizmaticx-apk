import { describe, expect, it } from 'vitest';
import {
  buildClientProfitabilityCsv,
  buildFinancialReportCsv,
  computeCashFlowSummary,
  escapeCsvCell,
  monthToIstDateRange,
} from '@/modules/dashboards-reports/calculations';

describe('dashboards-reports/calculations', () => {
  it('computes month start and end dates accurately including leap years', () => {
    expect(monthToIstDateRange('2026-12')).toEqual({
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    });
    expect(monthToIstDateRange('2024-02')).toEqual({
      fromDate: '2024-02-01',
      toDate: '2024-02-29',
    });
    expect(monthToIstDateRange('2026-02')).toEqual({
      fromDate: '2026-02-01',
      toDate: '2026-02-28',
    });
  });

  it('computes cash inflow vs outflow separately from agency profit', () => {
    const cf = computeCashFlowSummary({
      collectedPaise: 3000000, // 30,000
      refundedPaise: 200000, // 2,000
      overheadPaidPaise: 800000, // 8,000
      clientReimbursablePaidPaise: 300000, // 3,000
      clientIncludedAdSpendPaidPaise: 500000, // 5,000
    });

    expect(cf).toEqual({
      cashInflowPaise: 3000000,
      cashOutflowPaise: 1800000,
      netCashFlowPaise: 1200000,
      refundsOutflowPaise: 200000,
    });
  });

  it('neutralizes CSV formula injection payloads and quotes special characters', () => {
    expect(escapeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(escapeCsvCell('+SUM(A1:A2)')).toBe(`"'+SUM(A1:A2)"`);
    expect(escapeCsvCell('-1+2')).toBe(`"'-1+2"`);
    expect(escapeCsvCell('@evil')).toBe(`"'@evil"`);
    expect(escapeCsvCell('\t=1+1')).toBe(`"'\t=1+1"`);
    expect(escapeCsvCell('Normal, Client')).toBe(`"Normal, Client"`);
    expect(escapeCsvCell('Alpha Fitness')).toBe('Alpha Fitness');
  });

  it('serializes sanitized client profitability CSV rows', () => {
    const csv = buildClientProfitabilityCsv([
      {
        clientId: 'c1',
        businessName: '=SUM(1,2) Evil Co',
        status: 'active',
        activePackageName: 'Dominate',
        agreedPackageValuePaise: 2999900,
        billedPaise: 2999900,
        collectedPaise: 2999900,
        refundedPaise: 0,
        liveOutstandingPaise: 0,
        clientIncludedAdSpendPaidPaise: 500000,
        clientReimbursablePaidPaise: 0,
        directCostPaidPaise: 400000,
        netContributionReceivedBasisPaise: 2099900,
        activeWorkItemsCount: 3,
        deliveredOrPublishedInRangeCount: 2,
      },
    ]);

    expect(csv).toContain(`"'=SUM(1,2) Evil Co"`);
    expect(csv).toContain('Dominate');
    expect(csv).toContain('29999.00');
  });

  it('excludes salary row from manager financial CSV summary when includesSalaries is false', () => {
    const csv = buildFinancialReportCsv({
      accountingBasis: 'received_cash_basis',
      range: { fromDate: '2026-12-01', toDate: '2026-12-31' },
      includesSalaries: false,
      billedPaise: 1000000,
      collectedPaise: 1000000,
      refundedInRangePaise: 0,
      netCollectedPaise: 1000000,
      liveOutstandingPaise: 0,
      adBudgetIncludedPaise: 0,
      reimbursableBilledPaise: 0,
      overheadPaidPaise: 200000,
      overheadApprovedPendingPayPaise: 0,
      clientReimbursablePaidPaise: 0,
      clientIncludedAdSpendPaidPaise: 0,
      estimatedOperatingProfitPaise: 800000,
      cashFlow: {
        cashInflowPaise: 1000000,
        cashOutflowPaise: 200000,
        netCashFlowPaise: 800000,
        refundsOutflowPaise: 0,
      },
      expenseByCategoryPaise: {
        salaries: 500000,
        freelancers: 200000,
        camera_shoot: 0,
        travel: 0,
        software: 0,
        rent: 0,
        internet: 0,
        equipment: 0,
        advertising: 0,
        taxes: 0,
        other: 0,
      },
      aging: {
        asOfIstDate: '2026-12-11',
        totalOutstandingPaise: 0,
        buckets: [
          { bucket: 'not_due', label: 'Not Due', invoiceCount: 0, outstandingPaise: 0 },
          { bucket: 'days_1_30', label: '1-30 Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
          { bucket: 'days_31_60', label: '31-60 Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
          { bucket: 'days_60_plus', label: '60+ Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
        ],
        invoices: [],
      },
      workSummary: {
        activeProjectsCount: 1,
        pendingClientReviewCount: 0,
        inProgressWorkItemsCount: 1,
        deliveredThisMonthCount: 0,
      },
    });

    expect(csv).not.toContain('Expense: salaries');
    expect(csv).toContain('Expense: freelancers');
  });
});
