import { AppError } from '@/lib/api-error';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { EXPENSE_CATEGORIES } from '@/modules/expenses-ledger/types';
import type {
  AgencyFinancialReport,
  CashFlowSummary,
  ClientProfitabilityRow,
  DateRangeFilter,
} from './types';

export function getCurrentIstMonthIso(now: Date = new Date()): string {
  return getIstTodayIso(now).slice(0, 7);
}

export function monthToIstDateRange(yyyyMm: string): DateRangeFilter {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(yyyyMm);
  if (!m) {
    throw new AppError(422, 'VALIDATION_ERROR', `Invalid YYYY-MM month: ${yyyyMm}`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    fromDate: `${m[1]}-${m[2]}-01`,
    toDate: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function formatIstDateFromTimestamp(ts: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ts);
}

/**
 * Separates cash movement from agency profit:
 * Cash Outflow = Company Overhead Paid + Client Reimbursable Paid + Client Ad Spend Paid + Cash Refunds.
 */
export function computeCashFlowSummary(params: {
  collectedPaise: number;
  refundedPaise: number;
  overheadPaidPaise: number;
  clientReimbursablePaidPaise: number;
  clientIncludedAdSpendPaidPaise: number;
}): CashFlowSummary {
  const cashInflowPaise = params.collectedPaise;
  const cashOutflowPaise =
    params.overheadPaidPaise +
    params.clientReimbursablePaidPaise +
    params.clientIncludedAdSpendPaidPaise +
    params.refundedPaise;
  return {
    cashInflowPaise,
    cashOutflowPaise,
    netCashFlowPaise: cashInflowPaise - cashOutflowPaise,
    refundsOutflowPaise: params.refundedPaise,
  };
}

/** Neutralizes Excel/Sheets CSV formula injection and escapes quotes cleanly. */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r']/.test(str) && (str.startsWith("'") || /[",\n\r]/.test(str))) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function paiseToRupeesString(paise: number): string {
  return (paise / 100).toFixed(2);
}

export function serializeCsvRows(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
  }
  return lines.join('\r\n');
}

export function buildFinancialReportCsv(report: AgencyFinancialReport): string {
  const headers = ['Section', 'Metric', 'Amount (INR)', 'Notes'];
  const rows: Array<Array<string>> = [
    [
      'Period',
      `${report.range.fromDate} to ${report.range.toDate}`,
      '0.00',
      `Accounting Basis: Received (Cash) Basis`,
    ],
    ['Revenue & Cash In', 'Total Billed (Invoiced)', paiseToRupeesString(report.billedPaise), 'Issued invoices in period'],
    ['Revenue & Cash In', 'Gross Collected (Cash In)', paiseToRupeesString(report.collectedPaise), 'Received payments in period'],
    ['Revenue & Cash In', 'Cash Refunds in Period', paiseToRupeesString(report.refundedInRangePaise), 'Approved refunds'],
    ['Revenue & Cash In', 'Net Collected', paiseToRupeesString(report.netCollectedPaise), 'Collected minus refunds'],
    ['Receivables', 'Live Total Outstanding', paiseToRupeesString(report.liveOutstandingPaise), `As of ${report.aging.asOfIstDate}`],
    ['Pass-Through & Budgets', 'Bundled Client Ad Spend Paid', paiseToRupeesString(report.clientIncludedAdSpendPaidPaise), 'e.g. Dominate 5k Meta budget'],
    ['Pass-Through & Budgets', 'Client Reimbursable Paid', paiseToRupeesString(report.clientReimbursablePaidPaise), 'Excluded from agency overhead loss'],
    ['Company Overhead', 'Total Overhead Paid', paiseToRupeesString(report.overheadPaidPaise), report.includesSalaries ? 'Includes Owner salary ledger' : 'Salaries excluded for Manager'],
    ['Company Overhead', 'Overhead Approved Pending Payment', paiseToRupeesString(report.overheadApprovedPendingPayPaise), 'Approved bills awaiting payment'],
    ['Profit & Cash Flow', 'Estimated Operating Profit (Received Basis)', paiseToRupeesString(report.estimatedOperatingProfitPaise), 'Net Collected - Bundled Ad Spend - Overhead Paid'],
    ['Profit & Cash Flow', 'Total Cash Outflow', paiseToRupeesString(report.cashFlow.cashOutflowPaise), 'Overhead + Reimbursable + Ad Spend + Refunds'],
    ['Profit & Cash Flow', 'Net Cash Flow', paiseToRupeesString(report.cashFlow.netCashFlowPaise), 'Cash Inflow minus Cash Outflow'],
  ];

  for (const cat of EXPENSE_CATEGORIES) {
    if (!report.includesSalaries && cat === 'salaries') continue;
    rows.push([
      'Expense Category',
      `Expense: ${cat}`,
      paiseToRupeesString(report.expenseByCategoryPaise[cat] ?? 0),
      'Paid in period',
    ]);
  }

  for (const bucket of report.aging.buckets) {
    rows.push([
      'Receivables Aging',
      bucket.label,
      paiseToRupeesString(bucket.outstandingPaise),
      `${bucket.invoiceCount} open invoice(s)`,
    ]);
  }

  return serializeCsvRows(headers, rows);
}

export function buildClientProfitabilityCsv(rows: ClientProfitabilityRow[]): string {
  const headers = [
    'Client Name',
    'Status',
    'Active Package',
    'Agreed Package Value (INR)',
    'Billed in Range (INR)',
    'Collected in Range (INR)',
    'Refunds in Range (INR)',
    'Live Outstanding (INR)',
    'Bundled Ad Spend Paid (INR)',
    'Client Reimbursable Paid (INR)',
    'Direct Freelancer/Shoot Cost Paid (INR)',
    'Net Client Contribution (INR)',
    'Active Work Items',
    'Delivered/Published in Range',
  ];

  return serializeCsvRows(
    headers,
    rows.map((r) => [
      r.businessName,
      r.status,
      r.activePackageName ?? 'None',
      paiseToRupeesString(r.agreedPackageValuePaise),
      paiseToRupeesString(r.billedPaise),
      paiseToRupeesString(r.collectedPaise),
      paiseToRupeesString(r.refundedPaise),
      paiseToRupeesString(r.liveOutstandingPaise),
      paiseToRupeesString(r.clientIncludedAdSpendPaidPaise),
      paiseToRupeesString(r.clientReimbursablePaidPaise),
      paiseToRupeesString(r.directCostPaidPaise),
      paiseToRupeesString(r.netContributionReceivedBasisPaise),
      r.activeWorkItemsCount,
      r.deliveredOrPublishedInRangeCount,
    ]),
  );
}
