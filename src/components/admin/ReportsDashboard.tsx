'use client';

import { useState } from 'react';
import { BarChart3, Download, Lock, RefreshCw } from 'lucide-react';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import type {
  AgencyFinancialReport,
  ClientProfitabilityRow,
} from '@/modules/dashboards-reports/types';
import { EXPENSE_CATEGORIES } from '@/modules/expenses-ledger/types';
import type { Role } from '@/modules/identity-access/types';

export function ReportsDashboard({
  initialSummary,
  initialClients,
  currentUserRole,
}: {
  initialSummary: AgencyFinancialReport;
  initialClients: ClientProfitabilityRow[];
  currentUserRole: Role;
}) {
  const isOwner = currentUserRole === 'super_admin';
  const [summary, setSummary] = useState<AgencyFinancialReport>(initialSummary);
  const [clientRows, setClientRows] = useState<ClientProfitabilityRow[]>(initialClients);
  const [fromDate, setFromDate] = useState(initialSummary.range.fromDate);
  const [toDate, setToDate] = useState(initialSummary.range.toDate);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function applyRange(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = new URLSearchParams({ fromDate, toDate }).toString();
      const [finRes, cliRes] = await Promise.all([
        fetch(`/api/reports/financial?${qs}`),
        fetch(`/api/reports/clients?${qs}`),
      ]);
      const finJson = await finRes.json();
      const cliJson = await cliRes.json();
      if (!finRes.ok) {
        setErrorMsg(finJson.error?.message || 'Failed to load financial summary');
        return;
      }
      if (!cliRes.ok) {
        setErrorMsg(cliJson.error?.message || 'Failed to load client profitability');
        return;
      }
      setSummary(finJson.data as AgencyFinancialReport);
      setClientRows(cliJson.data as ClientProfitabilityRow[]);
    } finally {
      setLoading(false);
    }
  }

  function exportHref(format: 'csv' | 'pdf', dataset: 'summary' | 'clients'): string {
    const qs = new URLSearchParams({
      format,
      dataset,
      fromDate: summary.range.fromDate,
      toDate: summary.range.toDate,
    });
    return `/api/reports/export?${qs.toString()}`;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm sm:p-4">
        <form onSubmit={applyRange} className="flex w-full flex-wrap items-end gap-2.5 sm:w-auto sm:gap-3">
          <div className="w-[calc(50%-0.35rem)] sm:w-auto">
            <label className="mb-1 block text-xs font-medium text-slate-600">From (IST)</label>
            <input
              type="date"
              required
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:w-auto"
            />
          </div>
          <div className="w-[calc(50%-0.35rem)] sm:w-auto">
            <label className="mb-1 block text-xs font-medium text-slate-600">To (IST)</label>
            <input
              type="date"
              required
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm sm:w-auto"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Updating...' : 'Apply Range'}
          </button>
        </form>

        {isOwner ? (
          <div className="flex flex-wrap gap-2">
            <a
              href={exportHref('csv', 'summary')}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              P&L CSV
            </a>
            <a
              href={exportHref('pdf', 'summary')}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              P&L PDF
            </a>
            <a
              href={exportHref('csv', 'clients')}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Clients CSV
            </a>
            <a
              href={exportHref('pdf', 'clients')}
              className="inline-flex items-center gap-1 rounded-xl bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700"
            >
              <Download className="h-3.5 w-3.5" />
              Clients PDF
            </a>
          </div>
        ) : (
          <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            <Lock className="h-3.5 w-3.5" />
            Manager View: Salaries excluded & Exports Owner-only
          </div>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Total Billed (Issued)</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {formatInrFromPaise(summary.billedPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Net Collected (Cash In)</p>
          <p className="mt-1 text-xl font-bold text-emerald-700">
            {formatInrFromPaise(summary.netCollectedPaise)}
          </p>
          {summary.refundedInRangePaise > 0 && (
            <p className="mt-0.5 text-[11px] text-rose-600">
              After {formatInrFromPaise(summary.refundedInRangePaise)} refunds
            </p>
          )}
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Live Receivables Outstanding</p>
          <p className="mt-1 text-xl font-bold text-amber-700">
            {formatInrFromPaise(summary.liveOutstandingPaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">As of {summary.aging.asOfIstDate}</p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-sm">
          <p className="text-xs font-medium text-emerald-900">
            Operating Profit (Received Basis)
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-900">
            {formatInrFromPaise(summary.estimatedOperatingProfitPaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700">
            {summary.includesSalaries ? 'Includes Owner salary ledger' : 'Excludes salary ledger'}
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-sky-600" />
            <h2 className="font-semibold text-slate-900">Cash-Flow View</h2>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Actual cash movement separated from P&L & pass-through accounting.
          </p>
          <dl className="mt-4 space-y-2 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-600">Cash Inflow (Collected)</dt>
              <dd className="font-semibold text-emerald-700">
                {formatInrFromPaise(summary.cashFlow.cashInflowPaise)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Company Overhead Paid</dt>
              <dd className="font-medium text-slate-900">
                {formatInrFromPaise(summary.overheadPaidPaise)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Bundled Client Ad Spend Paid</dt>
              <dd className="font-medium text-slate-900">
                {formatInrFromPaise(summary.clientIncludedAdSpendPaidPaise)}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-600">Client Reimbursable Paid</dt>
              <dd className="font-medium text-slate-900">
                {formatInrFromPaise(summary.clientReimbursablePaidPaise)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-slate-100 pt-2">
              <dt className="font-semibold text-slate-800">Total Cash Outflow</dt>
              <dd className="font-semibold text-rose-700">
                {formatInrFromPaise(summary.cashFlow.cashOutflowPaise)}
              </dd>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2">
              <dt className="font-bold text-slate-900">Net Cash Flow</dt>
              <dd className="font-bold text-slate-900">
                {formatInrFromPaise(summary.cashFlow.netCashFlowPaise)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Expenses by Category (Paid)</h2>
          <p className="mt-1 text-[11px] text-slate-500">
            Selected period: {summary.range.fromDate} to {summary.range.toDate}
          </p>
          <dl className="mt-4 space-y-1.5 text-xs">
            {EXPENSE_CATEGORIES.filter((cat) => summary.includesSalaries || cat !== 'salaries').map(
              (cat) => {
                const amt = summary.expenseByCategoryPaise[cat] ?? 0;
                return (
                  <div key={cat} className="flex justify-between">
                    <dt className="capitalize text-slate-600">{cat.replace('_', ' ')}</dt>
                    <dd className="font-medium text-slate-900">{formatInrFromPaise(amt)}</dd>
                  </div>
                );
              },
            )}
          </dl>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Receivables Aging & Operations</h2>
          <p className="mt-1 text-[11px] text-slate-500">
            Open invoice aging as of {summary.aging.asOfIstDate}
          </p>
          <dl className="mt-4 space-y-2 text-xs">
            {summary.aging.buckets.map((b) => (
              <div key={b.bucket} className="flex justify-between">
                <dt className="text-slate-600">
                  {b.label} ({b.invoiceCount})
                </dt>
                <dd className="font-semibold text-slate-900">
                  {formatInrFromPaise(b.outstandingPaise)}
                </dd>
              </div>
            ))}
            <div className="border-t border-slate-100 pt-2">
              <div className="flex justify-between">
                <dt className="text-slate-600">Active Projects</dt>
                <dd className="font-semibold text-slate-900">
                  {summary.workSummary.activeProjectsCount}
                </dd>
              </div>
              <div className="mt-1 flex justify-between">
                <dt className="text-slate-600">Delivered / Published (This Month)</dt>
                <dd className="font-semibold text-emerald-700">
                  {summary.workSummary.deliveredThisMonthCount}
                </dd>
              </div>
            </div>
          </dl>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">
            Client-Wise Revenue, Costs & Contribution ({clientRows.length})
          </h2>
          <p className="text-xs text-slate-500">
            Received Cash Basis per client: Net Collected − Bundled Ad Spend − Client-linked Direct Costs.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Client / Package</th>
                <th className="px-4 py-3">Billed</th>
                <th className="px-4 py-3">Collected</th>
                <th className="px-4 py-3">Live Due</th>
                <th className="px-4 py-3">Bundled Ads / Direct Cost</th>
                <th className="px-4 py-3">Net Contribution</th>
                <th className="px-4 py-3">Work Delivered</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clientRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-sm text-slate-500">
                    No client records in scope.
                  </td>
                </tr>
              ) : (
                clientRows.map((row) => (
                  <tr key={row.clientId} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{row.businessName}</div>
                      <div className="text-[11px] text-slate-500">
                        {row.activePackageName ?? 'No Active Package'} • {row.status}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {formatInrFromPaise(row.billedPaise)}
                    </td>
                    <td className="px-4 py-3 font-semibold text-emerald-700">
                      {formatInrFromPaise(row.collectedPaise)}
                    </td>
                    <td className="px-4 py-3 font-medium text-amber-700">
                      {formatInrFromPaise(row.liveOutstandingPaise)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div>Ads: {formatInrFromPaise(row.clientIncludedAdSpendPaidPaise)}</div>
                      <div>Direct: {formatInrFromPaise(row.directCostPaidPaise)}</div>
                    </td>
                    <td className="px-4 py-3 font-bold text-slate-900">
                      {formatInrFromPaise(row.netContributionReceivedBasisPaise)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {row.deliveredOrPublishedInRangeCount} done ({row.activeWorkItemsCount} active)
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
