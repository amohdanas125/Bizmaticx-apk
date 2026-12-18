import { describe, expect, it } from 'vitest';
import {
  generateAgencyFinancialSummaryPdf,
  generateClientMonthlyReportPdf,
} from '@/modules/dashboards-reports/pdf';

describe('dashboards-reports/pdf', () => {
  it('generates valid Agency P&L Summary and Client Monthly Report PDF bytes', async () => {
    const agencyPdf = await generateAgencyFinancialSummaryPdf({
      accountingBasis: 'received_cash_basis',
      range: { fromDate: '2026-12-01', toDate: '2026-12-31' },
      includesSalaries: true,
      billedPaise: 4299800,
      collectedPaise: 2999900,
      refundedInRangePaise: 0,
      netCollectedPaise: 2999900,
      liveOutstandingPaise: 1299900,
      adBudgetIncludedPaise: 500000,
      reimbursableBilledPaise: 0,
      overheadPaidPaise: 600000,
      overheadApprovedPendingPayPaise: 0,
      clientReimbursablePaidPaise: 0,
      clientIncludedAdSpendPaidPaise: 500000,
      estimatedOperatingProfitPaise: 1899900,
      cashFlow: {
        cashInflowPaise: 2999900,
        cashOutflowPaise: 1100000,
        netCashFlowPaise: 1899900,
        refundsOutflowPaise: 0,
      },
      expenseByCategoryPaise: {
        salaries: 400000,
        freelancers: 200000,
        camera_shoot: 0,
        travel: 0,
        software: 0,
        rent: 0,
        internet: 0,
        equipment: 0,
        advertising: 500000,
        taxes: 0,
        other: 0,
      },
      aging: {
        asOfIstDate: '2026-12-11',
        totalOutstandingPaise: 1299900,
        buckets: [
          { bucket: 'not_due', label: 'Not Due', invoiceCount: 1, outstandingPaise: 1299900 },
          { bucket: 'days_1_30', label: '1-30 Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
          { bucket: 'days_31_60', label: '31-60 Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
          { bucket: 'days_60_plus', label: '60+ Days Overdue', invoiceCount: 0, outstandingPaise: 0 },
        ],
        invoices: [],
      },
      workSummary: {
        activeProjectsCount: 2,
        pendingClientReviewCount: 1,
        inProgressWorkItemsCount: 4,
        deliveredThisMonthCount: 3,
      },
    });

    expect(Buffer.from(agencyPdf).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(agencyPdf.byteLength).toBeGreaterThan(500);

    const clientPdf = await generateClientMonthlyReportPdf({
      month: '2026-12',
      range: { fromDate: '2026-12-01', toDate: '2026-12-31' },
      client: {
        id: 'c1',
        businessName: 'Alpha Fitness',
        contactName: 'Rahul',
      },
      activeContract: {
        packageName: 'Dominate',
        displayStatus: 'Active',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        agreedPricePaise: 2999900,
        netPricePaise: 2999900,
        includedAdBudgetPaise: 500000,
        deliverables: [
          { serviceName: 'Creative Reels', quantity: 7, period: 'monthly', usageCount: 4 },
        ],
      },
      workMetrics: {
        totalActiveProjects: 1,
        inProgressCount: 2,
        awaitingReviewCount: 1,
        approvedCount: 1,
        deliveredOrPublishedInMonthCount: 3,
      },
      workItemsInMonth: [
        {
          id: 'w1',
          title: 'Reel #1 — Winter Transformation',
          contentType: 'reel',
          stage: 'published',
          revisionCount: 1,
          dueDate: '2026-12-10',
          publishDate: '2026-12-11',
        },
      ],
      billingMetrics: {
        billedInMonthPaise: 2999900,
        paidInMonthPaise: 2000000,
        creditedOrRefundedInMonthPaise: 0,
        totalLiveOutstandingPaise: 999900,
        nextDueDate: '2026-12-20',
      },
    });

    expect(Buffer.from(clientPdf).subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(clientPdf.byteLength).toBeGreaterThan(500);
  });
});
