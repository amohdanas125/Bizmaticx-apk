import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '@/db';
import { creditNotesRefunds } from '@/db/schema';
import { AppError } from '@/lib/api-error';
import {
  getAgingReport,
  getBillingSummary,
  getClientBillingOverview,
  listInvoices,
  listPayments,
} from '@/modules/billing-payments/service';
import {
  getClientPackageView,
  listAssignedClientIds,
  listClients,
  listContracts,
} from '@/modules/clients-packages/service';
import { computeOperatingProfitReceivedBasis } from '@/modules/expenses-ledger/calculations';
import { getExpenseSummary, listExpenses } from '@/modules/expenses-ledger/service';
import { recordAuditLog } from '@/modules/identity-access/audit';
import { assertHasRole, requireOwnerApproval } from '@/modules/identity-access/guards';
import type { AuthContext } from '@/modules/identity-access/types';
import { getWorkSummary, listProjects, listWorkItems } from '@/modules/work-storage/service';
import {
  buildClientProfitabilityCsv,
  buildFinancialReportCsv,
  computeCashFlowSummary,
  formatIstDateFromTimestamp,
  getCurrentIstMonthIso,
  monthToIstDateRange,
} from './calculations';
import {
  generateAgencyFinancialSummaryPdf,
  generateClientMonthlyReportPdf,
  generateClientProfitabilityPdf,
} from './pdf';
import type {
  AgencyFinancialReport,
  ClientMonthlyReport,
  ClientProfitabilityRow,
  DateRangeFilter,
  ReportExportDataset,
  ReportExportFormat,
} from './types';

function resolveRange(range?: Partial<DateRangeFilter>): DateRangeFilter {
  const defaults = monthToIstDateRange(getCurrentIstMonthIso());
  const fromDate = range?.fromDate || defaults.fromDate;
  const toDate = range?.toDate || defaults.toDate;
  if (fromDate > toDate) {
    throw new AppError(422, 'VALIDATION_ERROR', 'fromDate must be on or before toDate');
  }
  return { fromDate, toDate };
}

function isInRange(dateIso: string | null | undefined, range: DateRangeFilter): boolean {
  if (!dateIso) return false;
  return dateIso >= range.fromDate && dateIso <= range.toDate;
}

async function listApprovedRefundsInRange(
  db: AppDatabase,
  ctx: AuthContext,
  range: DateRangeFilter,
): Promise<{ clientId: string; amountPaise: number }[]> {
  const assigned = ctx.role === 'super_admin' ? null : await listAssignedClientIds(db, ctx.userId);
  if (assigned && assigned.length === 0) {
    return [];
  }

  const conditions = [
    eq(creditNotesRefunds.approvalStatus, 'approved'),
    eq(creditNotesRefunds.entryType, 'refund'),
  ];
  if (assigned) {
    conditions.push(inArray(creditNotesRefunds.clientId, assigned));
  }

  const rows = await db
    .select({
      clientId: creditNotesRefunds.clientId,
      amountPaise: creditNotesRefunds.amountPaise,
      approvedAt: creditNotesRefunds.approvedAt,
      createdAt: creditNotesRefunds.createdAt,
    })
    .from(creditNotesRefunds)
    .where(and(...conditions));

  return rows
    .filter((r) => isInRange(formatIstDateFromTimestamp(r.approvedAt ?? r.createdAt), range))
    .map((r) => ({ clientId: r.clientId, amountPaise: r.amountPaise }));
}

export async function getAgencyFinancialReport(
  db: AppDatabase,
  ctx: AuthContext,
  rangeInput?: Partial<DateRangeFilter>,
): Promise<AgencyFinancialReport> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  const range = resolveRange(rangeInput);
  const includesSalaries = ctx.role === 'super_admin';

  const [billing, expenses, aging, workSummary, rangeRefunds] = await Promise.all([
    getBillingSummary(db, ctx, range),
    getExpenseSummary(db, ctx, range),
    getAgingReport(db, ctx),
    getWorkSummary(db, ctx),
    listApprovedRefundsInRange(db, ctx, range),
  ]);

  const refundedInRangePaise = rangeRefunds.reduce((sum, r) => sum + r.amountPaise, 0);

  const profit = computeOperatingProfitReceivedBasis({
    collectedPaise: billing.collectedPaise,
    refundedPaise: refundedInRangePaise,
    includedAdSpendPaidPaise: expenses.clientIncludedAdSpendPaidPaise,
    overheadPaidPaise: expenses.overheadPaidPaise,
  });

  const cashFlow = computeCashFlowSummary({
    collectedPaise: billing.collectedPaise,
    refundedPaise: refundedInRangePaise,
    overheadPaidPaise: expenses.overheadPaidPaise,
    clientReimbursablePaidPaise: expenses.clientReimbursablePaidPaise,
    clientIncludedAdSpendPaidPaise: expenses.clientIncludedAdSpendPaidPaise,
  });

  return {
    accountingBasis: 'received_cash_basis',
    range,
    includesSalaries,
    billedPaise: billing.billedPaise,
    collectedPaise: billing.collectedPaise,
    refundedInRangePaise,
    netCollectedPaise: profit.netCollectedPaise,
    liveOutstandingPaise: aging.totalOutstandingPaise,
    adBudgetIncludedPaise: billing.adBudgetIncludedPaise,
    reimbursableBilledPaise: billing.reimbursableBilledPaise,
    overheadPaidPaise: expenses.overheadPaidPaise,
    overheadApprovedPendingPayPaise: expenses.overheadApprovedPendingPayPaise,
    clientReimbursablePaidPaise: expenses.clientReimbursablePaidPaise,
    clientIncludedAdSpendPaidPaise: expenses.clientIncludedAdSpendPaidPaise,
    estimatedOperatingProfitPaise: profit.estimatedOperatingProfitPaise,
    cashFlow,
    expenseByCategoryPaise: expenses.byCategoryPaise,
    aging,
    workSummary,
  };
}

export async function getClientProfitabilityReport(
  db: AppDatabase,
  ctx: AuthContext,
  rangeInput?: Partial<DateRangeFilter>,
): Promise<ClientProfitabilityRow[]> {
  assertHasRole(ctx, ['super_admin', 'admin_manager']);
  const range = resolveRange(rangeInput);

  const [clientsRes, contracts, allInvoices, allPayments, paidExpenses, rangeRefunds, workItems] =
    await Promise.all([
      listClients(db, ctx, { pageSize: 500 }),
      listContracts(db, ctx),
      listInvoices(db, ctx),
      listPayments(db, ctx),
      listExpenses(db, ctx, {
        approvalStatus: 'paid',
        fromDate: range.fromDate,
        toDate: range.toDate,
      }),
      listApprovedRefundsInRange(db, ctx, range),
      listWorkItems(db, ctx),
    ]);

  const rows: ClientProfitabilityRow[] = clientsRes.items.map((client) => {
    const activeContracts = contracts.filter(
      (c) =>
        c.clientId === client.id &&
        c.approvalStatus === 'approved' &&
        c.lifecycleStatus === 'active',
    );
    const activePackageName = activeContracts[0]?.packageName ?? null;
    const agreedPackageValuePaise = activeContracts.reduce((s, c) => s + c.netPricePaise, 0);

    const clientInvoices = allInvoices.filter(
      (i) =>
        i.clientId === client.id &&
        ['issued', 'partially_paid', 'paid', 'refunded'].includes(i.status),
    );
    const billedPaise = clientInvoices
      .filter((i) => isInRange(i.issueDate, range))
      .reduce((s, i) => s + i.totalPaise, 0);
    const liveOutstandingPaise = clientInvoices.reduce((s, i) => s + i.outstandingPaise, 0);

    const collectedPaise = allPayments
      .filter(
        (p) =>
          p.clientId === client.id &&
          p.status === 'recorded' &&
          isInRange(p.paidAt, range),
      )
      .reduce((s, p) => s + p.amountPaise, 0);

    const refundedPaise = rangeRefunds
      .filter((r) => r.clientId === client.id)
      .reduce((s, r) => s + r.amountPaise, 0);

    const clientExpenses = paidExpenses.filter((e) => e.clientId === client.id);
    let clientIncludedAdSpendPaidPaise = 0;
    let clientReimbursablePaidPaise = 0;
    let directCostPaidPaise = 0;

    for (const exp of clientExpenses) {
      if (exp.expenseScope === 'client_included_ad_spend') {
        clientIncludedAdSpendPaidPaise += exp.amountPaise;
      } else if (exp.expenseScope === 'client_reimbursable') {
        clientReimbursablePaidPaise += exp.amountPaise;
      } else if (exp.expenseScope === 'company_overhead') {
        directCostPaidPaise += exp.amountPaise;
      }
    }

    const netContributionReceivedBasisPaise =
      collectedPaise - refundedPaise - clientIncludedAdSpendPaidPaise - directCostPaidPaise;

    const clientWork = workItems.filter((w) => w.clientId === client.id);
    const activeWorkItemsCount = clientWork.filter(
      (w) => !['delivered', 'published'].includes(w.stage),
    ).length;
    const deliveredOrPublishedInRangeCount = clientWork.filter(
      (w) =>
        ['delivered', 'published'].includes(w.stage) &&
        isInRange(formatIstDateFromTimestamp(w.updatedAt), range),
    ).length;

    return {
      clientId: client.id,
      businessName: client.businessName,
      status: client.status,
      activePackageName,
      agreedPackageValuePaise,
      billedPaise,
      collectedPaise,
      refundedPaise,
      liveOutstandingPaise,
      clientIncludedAdSpendPaidPaise,
      clientReimbursablePaidPaise,
      directCostPaidPaise,
      netContributionReceivedBasisPaise,
      activeWorkItemsCount,
      deliveredOrPublishedInRangeCount,
    };
  });

  return rows.sort(
    (a, b) =>
      b.collectedPaise - a.collectedPaise || a.businessName.localeCompare(b.businessName),
  );
}

export async function getClientMonthlyReport(
  db: AppDatabase,
  ctx: AuthContext,
  monthInput?: string,
): Promise<ClientMonthlyReport> {
  assertHasRole(ctx, ['client']);
  if (!ctx.clientId) {
    throw new AppError(403, 'FORBIDDEN', 'Client account is not linked to a client profile');
  }

  const month = monthInput ?? getCurrentIstMonthIso();
  const range = monthToIstDateRange(month);

  const [pkgView, billingOverview, projectList, itemList] = await Promise.all([
    getClientPackageView(db, ctx),
    getClientBillingOverview(db, ctx, ctx.clientId),
    listProjects(db, ctx),
    listWorkItems(db, ctx),
  ]);

  const activeContract = pkgView.activeContract
    ? {
        packageName: pkgView.activeContract.packageName,
        displayStatus: pkgView.activeContract.displayStatus,
        startDate: pkgView.activeContract.startDate,
        endDate: pkgView.activeContract.endDate,
        agreedPricePaise: pkgView.activeContract.agreedPricePaise,
        netPricePaise: pkgView.activeContract.netPricePaise,
        includedAdBudgetPaise: pkgView.activeContract.includedAdBudgetPaise,
        deliverables: pkgView.activeContract.deliverables.map((d) => ({
          serviceName: d.serviceName,
          quantity: d.quantity,
          period: d.period,
          usageCount: d.usageCount,
        })),
      }
    : null;

  const billedInMonthPaise = billingOverview.invoices
    .filter(
      (inv) =>
        ['issued', 'partially_paid', 'paid', 'refunded'].includes(inv.status) &&
        isInRange(inv.issueDate, range),
    )
    .reduce((sum, inv) => sum + inv.totalPaise, 0);

  const paidInMonthPaise = billingOverview.payments
    .filter((pay) => pay.status === 'recorded' && isInRange(pay.paidAt, range))
    .reduce((sum, pay) => sum + pay.amountPaise, 0);

  const creditedOrRefundedInMonthPaise = billingOverview.creditNotes
    .filter(
      (cn) =>
        cn.approvalStatus === 'approved' &&
        isInRange(formatIstDateFromTimestamp(cn.approvedAt ?? cn.createdAt), range),
    )
    .reduce((sum, cn) => sum + cn.amountPaise, 0);

  const workItemsInMonth = itemList.filter(
    (w) =>
      isInRange(w.dueDate, range) ||
      isInRange(w.publishDate, range) ||
      isInRange(formatIstDateFromTimestamp(w.updatedAt), range) ||
      isInRange(formatIstDateFromTimestamp(w.createdAt), range),
  );

  let inProgressCount = 0;
  let awaitingReviewCount = 0;
  let approvedCount = 0;
  let deliveredOrPublishedInMonthCount = 0;

  for (const w of workItemsInMonth) {
    if (['review', 'changes'].includes(w.stage)) awaitingReviewCount++;
    if (w.stage === 'approved') approvedCount++;
    if (!['delivered', 'published'].includes(w.stage)) inProgressCount++;
    if (
      ['delivered', 'published'].includes(w.stage) &&
      (isInRange(w.publishDate, range) || isInRange(formatIstDateFromTimestamp(w.updatedAt), range))
    ) {
      deliveredOrPublishedInMonthCount++;
    }
  }

  return {
    month,
    range,
    client: pkgView.client,
    activeContract,
    workMetrics: {
      totalActiveProjects: projectList.filter((p) => p.status === 'active').length,
      inProgressCount,
      awaitingReviewCount,
      approvedCount,
      deliveredOrPublishedInMonthCount,
    },
    workItemsInMonth: workItemsInMonth.map((w) => ({
      id: w.id,
      title: w.title,
      contentType: w.contentType,
      stage: w.stage,
      revisionCount: w.revisionCount,
      dueDate: w.dueDate,
      publishDate: w.publishDate,
    })),
    billingMetrics: {
      billedInMonthPaise,
      paidInMonthPaise,
      creditedOrRefundedInMonthPaise,
      totalLiveOutstandingPaise: billingOverview.outstandingPaise,
      nextDueDate: billingOverview.nextDueDate,
    },
  };
}

export async function exportClientMonthlyPdf(
  db: AppDatabase,
  ctx: AuthContext,
  monthInput?: string,
): Promise<{ filename: string; body: Uint8Array }> {
  const report = await getClientMonthlyReport(db, ctx, monthInput);
  const body = await generateClientMonthlyReportPdf(report);
  const safeClient = report.client.businessName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  return {
    filename: `bizmaticx-report-${safeClient}-${report.month}.pdf`,
    body,
  };
}

export async function exportAgencyReport(
  db: AppDatabase,
  ctx: AuthContext,
  params: {
    format: ReportExportFormat;
    dataset: ReportExportDataset;
    fromDate: string;
    toDate: string;
  },
): Promise<{ filename: string; contentType: string; body: string | Uint8Array }> {
  requireOwnerApproval(ctx);
  const range = resolveRange({ fromDate: params.fromDate, toDate: params.toDate });

  let filename: string;
  let contentType: string;
  let body: string | Uint8Array;

  if (params.dataset === 'clients') {
    const clientRows = await getClientProfitabilityReport(db, ctx, range);
    if (params.format === 'pdf') {
      filename = `bizmaticx-clients-${range.fromDate}-to-${range.toDate}.pdf`;
      contentType = 'application/pdf';
      body = await generateClientProfitabilityPdf(clientRows, range);
    } else {
      filename = `bizmaticx-clients-${range.fromDate}-to-${range.toDate}.csv`;
      contentType = 'text/csv; charset=utf-8';
      body = buildClientProfitabilityCsv(clientRows);
    }
  } else {
    const summary = await getAgencyFinancialReport(db, ctx, range);
    if (params.format === 'pdf') {
      filename = `bizmaticx-pnl-${range.fromDate}-to-${range.toDate}.pdf`;
      contentType = 'application/pdf';
      body = await generateAgencyFinancialSummaryPdf(summary);
    } else {
      filename = `bizmaticx-pnl-${range.fromDate}-to-${range.toDate}.csv`;
      contentType = 'text/csv; charset=utf-8';
      body = buildFinancialReportCsv(summary);
    }
  }

  await db.transaction(async (tx) => {
    await recordAuditLog(tx, {
      actorUserId: ctx.userId,
      action: 'report.exported',
      entityType: 'report',
      entityId: ctx.userId,
      afterJson: {
        format: params.format,
        dataset: params.dataset,
        fromDate: range.fromDate,
        toDate: range.toDate,
      },
    });
  });

  return { filename, contentType, body };
}
