'use client';

import { useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import type { SerializedAdSnapshot } from '@/components/admin/AdsAccountingManager';
import type { ClientMonthlyReport } from '@/modules/dashboards-reports/types';
import { WORK_STAGE_META, CONTENT_TYPE_LABELS } from '@/components/work/work-labels';
import type { WorkContentType, WorkStage } from '@/modules/work-storage/types';

export function MyReportsView({
  initialReport,
  adSnapshots = [],
  adDisclaimer,
}: {
  initialReport: ClientMonthlyReport;
  adSnapshots?: SerializedAdSnapshot[];
  adDisclaimer?: string;
}) {
  const [report, setReport] = useState<ClientMonthlyReport>(initialReport);
  const [month, setMonth] = useState(initialReport.month);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function loadMonth(nextMonth: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(nextMonth)) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/client/reports?month=${encodeURIComponent(nextMonth)}`);
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to load monthly report');
        return;
      }
      setReport(json.data as ClientMonthlyReport);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <label htmlFor="report-month" className="text-xs font-medium text-slate-600">
            Select Month:
          </label>
          <input
            id="report-month"
            type="month"
            value={month}
            onChange={(e) => {
              const val = e.target.value;
              setMonth(val);
              void loadMonth(val);
            }}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          {loading && <RefreshCw className="h-4 w-4 animate-spin text-slate-500" />}
        </div>

        <a
          href={`/api/client/reports/pdf?month=${encodeURIComponent(report.month)}`}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Download className="h-4 w-4" />
          Download Monthly PDF ({report.month})
        </a>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Active Package</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {report.activeContract?.packageName ?? 'No Active Package'}
          </p>
          {report.activeContract && (
            <p className="mt-0.5 text-[11px] text-slate-500">
              {report.activeContract.displayStatus} • Ends {report.activeContract.endDate}
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Billed in {report.month}</p>
          <p className="mt-1 text-lg font-bold text-slate-900">
            {formatInrFromPaise(report.billingMetrics.billedInMonthPaise)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Paid in {report.month}</p>
          <p className="mt-1 text-lg font-bold text-emerald-700">
            {formatInrFromPaise(report.billingMetrics.paidInMonthPaise)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Total Live Outstanding</p>
          <p className="mt-1 text-lg font-bold text-amber-700">
            {formatInrFromPaise(report.billingMetrics.totalLiveOutstandingPaise)}
          </p>
          {report.billingMetrics.nextDueDate && (
            <p className="mt-0.5 text-[11px] text-slate-500">
              Next due {report.billingMetrics.nextDueDate}
            </p>
          )}
        </div>
      </div>

      {report.activeContract && report.activeContract.deliverables.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-900">Package Deliverables Tracker</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {report.activeContract.deliverables.map((d) => (
              <div
                key={`${d.serviceName}-${d.period}`}
                className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs"
              >
                <p className="font-semibold text-slate-900">{d.serviceName}</p>
                <p className="mt-1 text-slate-600">
                  Used {d.usageCount} / {d.quantity === null ? 'Unlimited' : d.quantity} ({d.period})
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">
            Meta & Google Ads Performance ({adSnapshots.length})
          </h2>
          {adDisclaimer && <p className="mt-1 text-[11px] text-slate-500">{adDisclaimer}</p>}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Campaign</th>
                <th className="px-4 py-3">Period</th>
                <th className="px-4 py-3">Spend</th>
                <th className="px-4 py-3">Impr / Clicks</th>
                <th className="px-4 py-3">Leads / CPL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {adSnapshots.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                    No campaign performance snapshots uploaded yet.
                  </td>
                </tr>
              ) : (
                adSnapshots.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{s.campaignName}</p>
                      <p className="text-[11px] uppercase text-slate-500">
                        {s.platform.replace('_', ' ')} • {s.source}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {s.reportingPeriodStart} to {s.reportingPeriodEnd}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {formatInrFromPaise(s.spendPaise)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {s.impressions.toLocaleString('en-IN')} / {s.clicks.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 font-semibold text-sky-700">
                      {s.leadsCount} • {formatInrFromPaise(s.cplPaise)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="font-semibold text-slate-900">
            Work Activity in {report.month} ({report.workItemsInMonth.length})
          </h2>
          <p className="text-xs text-slate-500">
            {report.workMetrics.deliveredOrPublishedInMonthCount} delivered/published •{' '}
            {report.workMetrics.awaitingReviewCount} awaiting review •{' '}
            {report.workMetrics.inProgressCount} in production
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Deliverable</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3">Revisions</th>
                <th className="px-4 py-3">Target / Publish Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.workItemsInMonth.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-500">
                    No deliverables recorded for {report.month}.
                  </td>
                </tr>
              ) : (
                report.workItemsInMonth.map((item) => {
                  const stageMeta =
                    WORK_STAGE_META[item.stage as WorkStage] ?? WORK_STAGE_META.brief_received;
                  const typeLabel =
                    CONTENT_TYPE_LABELS[item.contentType as WorkContentType] ?? item.contentType;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{item.title}</div>
                        <div className="text-[11px] text-slate-500">{typeLabel}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${stageMeta.badgeClass}`}
                        >
                          {stageMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{item.revisionCount}</td>
                      <td className="px-4 py-3 text-slate-600">
                        {item.publishDate || item.dueDate || '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
