'use client';

import { Download, FileSpreadsheet, Megaphone, Plus, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import {
  AD_PLATFORMS,
  type AdPlatform,
  type AdReconciliationRow,
  type AdSnapshotRecord,
} from '@/modules/ads-accounting/types';
import type { Role } from '@/modules/identity-access/types';

export interface SerializedAdSnapshot
  extends Omit<AdSnapshotRecord, 'lastUpdatedAt' | 'createdAt'> {
  lastUpdatedAt: string;
  createdAt: string;
}

export function AdsAccountingManager({
  initialSnapshots,
  initialReconciliation,
  disclaimer,
  clients,
  currentUserRole,
}: {
  initialSnapshots: SerializedAdSnapshot[];
  initialReconciliation: AdReconciliationRow[];
  disclaimer: string;
  clients: { id: string; businessName: string }[];
  currentUserRole: Role;
}) {
  const isOwner = currentUserRole === 'super_admin';
  const [snapshots, setSnapshots] = useState<SerializedAdSnapshot[]>(initialSnapshots);
  const [reconciliation, setReconciliation] =
    useState<AdReconciliationRow[]>(initialReconciliation);
  const [clientFilter, setClientFilter] = useState<string>('all');

  const today = getIstTodayIso();
  const [csvClientId, setCsvClientId] = useState(clients[0]?.id ?? '');
  const [csvPlatform, setCsvPlatform] = useState<AdPlatform>('meta_ads');
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvText, setCsvText] = useState('');

  const [snapClientId, setSnapClientId] = useState(clients[0]?.id ?? '');
  const [snapPlatform, setSnapPlatform] = useState<AdPlatform>('meta_ads');
  const [snapCampaign, setSnapCampaign] = useState('');
  const [snapStart, setSnapStart] = useState(today);
  const [snapEnd, setSnapEnd] = useState(today);
  const [snapSpendRupees, setSnapSpendRupees] = useState('');
  const [snapImpressions, setSnapImpressions] = useState('0');
  const [snapReach, setSnapReach] = useState('0');
  const [snapClicks, setSnapClicks] = useState('0');
  const [snapLeads, setSnapLeads] = useState('0');

  const [acctFrom, setAcctFrom] = useState('');
  const [acctTo, setAcctTo] = useState('');
  const [acctLedger, setAcctLedger] = useState<'all' | 'invoices' | 'receipts' | 'expenses'>('all');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const visibleSnapshots = useMemo(() => {
    if (clientFilter === 'all') return snapshots;
    return snapshots.filter((s) => s.clientId === clientFilter);
  }, [snapshots, clientFilter]);

  const visibleReconciliation = useMemo(() => {
    if (clientFilter === 'all') return reconciliation;
    return reconciliation.filter((r) => r.clientId === clientFilter);
  }, [reconciliation, clientFilter]);

  async function refreshData() {
    const [snapRes, recRes] = await Promise.all([
      fetch('/api/ads/snapshots'),
      fetch('/api/ads/reconciliation'),
    ]);
    if (snapRes.ok) {
      const sJson = await snapRes.json();
      setSnapshots(sJson.data ?? []);
    }
    if (recRes.ok) {
      const rJson = await recRes.json();
      setReconciliation(rJson.data?.rows ?? []);
    }
  }

  async function handleCsvImport(e: React.FormEvent) {
    e.preventDefault();
    if (!csvClientId) return;
    setBusyKey('csv');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      let res: Response;
      if (csvFile) {
        const fd = new FormData();
        fd.append('clientId', csvClientId);
        fd.append('platform', csvPlatform);
        fd.append('file', csvFile);
        res = await fetch('/api/ads/import-csv', { method: 'POST', body: fd });
      } else {
        res = await fetch('/api/ads/import-csv', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: csvClientId,
            platform: csvPlatform,
            csvContent: csvText,
          }),
        });
      }
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'CSV import failed');
        return;
      }
      await refreshData();
      setCsvFile(null);
      setCsvText('');
      setSuccessMsg(`Imported ${json.data.length} campaign snapshot(s).`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateSnapshot(e: React.FormEvent) {
    e.preventDefault();
    if (!snapClientId) return;
    setBusyKey('snap');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/ads/snapshots', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: snapClientId,
          platform: snapPlatform,
          campaignName: snapCampaign,
          reportingPeriodStart: snapStart,
          reportingPeriodEnd: snapEnd,
          spendPaise: Math.round(Number(snapSpendRupees || '0') * 100),
          impressions: Math.max(0, Math.round(Number(snapImpressions || '0'))),
          reach: Math.max(0, Math.round(Number(snapReach || '0'))),
          clicks: Math.max(0, Math.round(Number(snapClicks || '0'))),
          leadsCount: Math.max(0, Math.round(Number(snapLeads || '0'))),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to save snapshot');
        return;
      }
      await refreshData();
      setSnapCampaign('');
      setSnapSpendRupees('');
      setSuccessMsg('Ad campaign snapshot recorded.');
    } finally {
      setBusyKey(null);
    }
  }

  const accountingCsvUrl = (() => {
    const p = new URLSearchParams({ ledger: acctLedger, format: 'csv' });
    if (acctFrom) p.set('from', acctFrom);
    if (acctTo) p.set('to', acctTo);
    return `/api/reports/accounting-export?${p.toString()}`;
  })();

  const accountingJsonUrl = (() => {
    const p = new URLSearchParams({ ledger: acctLedger, format: 'json' });
    if (acctFrom) p.set('from', acctFrom);
    if (acctTo) p.set('to', acctTo);
    return `/api/reports/accounting-export?${p.toString()}`;
  })();

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {successMsg}
        </div>
      )}

      <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
        <strong>Attribution & Financial Separation:</strong> {disclaimer}
      </div>

      {isOwner && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tally / Zoho Books Accounting Export (Owner Only)
              </h2>
              <p className="text-xs text-slate-500">
                Download formula-safe Sales Invoices, Receipts, and Expenses/Payouts ledger vouchers
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Accounting from date"
                value={acctFrom}
                onChange={(e) => setAcctFrom(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="date"
                aria-label="Accounting to date"
                value={acctTo}
                onChange={(e) => setAcctTo(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <select
                aria-label="Accounting ledger filter"
                value={acctLedger}
                onChange={(e) =>
                  setAcctLedger(e.target.value as 'all' | 'invoices' | 'receipts' | 'expenses')
                }
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="all">All Vouchers</option>
                <option value="invoices">Sales Invoices</option>
                <option value="receipts">Collections / Receipts</option>
                <option value="expenses">Expenses & Payouts</option>
              </select>
              <a
                href={accountingCsvUrl}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Download className="h-3.5 w-3.5" /> Accounting CSV
              </a>
              <a
                href={accountingJsonUrl}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                JSON Pack
              </a>
            </div>
          </div>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <form
          onSubmit={handleCsvImport}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-sky-600" />
            <h2 className="text-sm font-bold text-slate-900">Import Meta / Google Ads CSV</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={csvClientId}
              onChange={(e) => setCsvClientId(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                </option>
              ))}
            </select>
            <select
              value={csvPlatform}
              onChange={(e) => setCsvPlatform(e.target.value as AdPlatform)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {AD_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p === 'meta_ads' ? 'Meta Ads' : 'Google Ads'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Upload CSV File (or paste CSV rows below)
            </label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setCsvFile(e.target.files?.[0] ?? null)}
              className="block text-xs text-slate-600"
            />
          </div>
          <textarea
            rows={3}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="Campaign name,Reporting starts,Reporting ends,Amount spent (INR),Impressions,Reach,Link clicks,Results"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-[11px]"
          />
          <button
            type="submit"
            disabled={busyKey === 'csv' || (!csvFile && !csvText.trim())}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            {busyKey === 'csv' ? 'Importing...' : 'Import Ads CSV'}
          </button>
        </form>

        <form
          onSubmit={handleCreateSnapshot}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <div className="flex items-center gap-2">
            <Megaphone className="h-4 w-4 text-emerald-600" />
            <h2 className="text-sm font-bold text-slate-900">Record Campaign Snapshot</h2>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <select
              value={snapClientId}
              onChange={(e) => setSnapClientId(e.target.value)}
              required
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                </option>
              ))}
            </select>
            <select
              value={snapPlatform}
              onChange={(e) => setSnapPlatform(e.target.value as AdPlatform)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              {AD_PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {p === 'meta_ads' ? 'Meta Ads' : 'Google Ads'}
                </option>
              ))}
            </select>
            <input
              required
              value={snapCampaign}
              onChange={(e) => setSnapCampaign(e.target.value)}
              placeholder="Campaign Name"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
            />
            <input
              type="date"
              required
              value={snapStart}
              onChange={(e) => setSnapStart(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="date"
              required
              value={snapEnd}
              onChange={(e) => setSnapEnd(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="0"
              step="0.01"
              required
              value={snapSpendRupees}
              onChange={(e) => setSnapSpendRupees(e.target.value)}
              placeholder="Platform Spend (INR)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="0"
              value={snapLeads}
              onChange={(e) => setSnapLeads(e.target.value)}
              placeholder="Leads Count"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              type="number"
              min="0"
              value={snapImpressions}
              onChange={(e) => setSnapImpressions(e.target.value)}
              placeholder="Impressions"
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min="0"
                value={snapReach}
                onChange={(e) => setSnapReach(e.target.value)}
                placeholder="Reach"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                type="number"
                min="0"
                value={snapClicks}
                onChange={(e) => setSnapClicks(e.target.value)}
                placeholder="Clicks"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busyKey === 'snap'}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Save Snapshot
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">
            Agency Fee vs Client Collections vs Platform Ad Spend
          </h2>
          <select
            aria-label="Filter by client"
            value={clientFilter}
            onChange={(e) => setClientFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          >
            <option value="all">All Clients</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.businessName}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2.5">Client</th>
                <th className="px-3 py-2.5">Agency Fee Billed</th>
                <th className="px-3 py-2.5">Bundled Ad Budget</th>
                <th className="px-3 py-2.5">Payments Collected</th>
                <th className="px-3 py-2.5">Ad Budget Paid (Ledger)</th>
                <th className="px-3 py-2.5">Reported Ad Spend</th>
                <th className="px-3 py-2.5">Leads / Avg CPL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visibleReconciliation.map((r) => (
                <tr key={r.clientId}>
                  <td className="px-3 py-2.5 font-semibold text-slate-900">{r.businessName}</td>
                  <td className="px-3 py-2.5">{formatInrFromPaise(r.agencyFeeBilledPaise)}</td>
                  <td className="px-3 py-2.5">{formatInrFromPaise(r.includedAdBudgetBilledPaise)}</td>
                  <td className="px-3 py-2.5 font-semibold text-emerald-700">
                    {formatInrFromPaise(r.clientPaymentsCollectedPaise)}
                  </td>
                  <td className="px-3 py-2.5">{formatInrFromPaise(r.includedAdSpendPaidPaise)}</td>
                  <td className="px-3 py-2.5 font-semibold text-sky-700">
                    {formatInrFromPaise(r.reportedPlatformSpendPaise)}
                  </td>
                  <td className="px-3 py-2.5">
                    {r.totalLeads} leads • {formatInrFromPaise(r.averageCplPaise)} CPL
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Campaign Performance Snapshots ({visibleSnapshots.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Client / Campaign</th>
                <th className="px-4 py-3">Platform / Source</th>
                <th className="px-4 py-3">Period</th>
                <th className="px-4 py-3">Spend</th>
                <th className="px-4 py-3">Impr / Reach / Clicks</th>
                <th className="px-4 py-3">Leads / CPL</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visibleSnapshots.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                    No campaign snapshots imported yet.
                  </td>
                </tr>
              ) : (
                visibleSnapshots.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{s.campaignName}</p>
                      <p className="text-[11px] text-slate-500">{s.clientName}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-semibold uppercase text-slate-800">
                        {s.platform.replace('_', ' ')}
                      </span>{' '}
                      <span className="text-[11px] text-slate-500">({s.source})</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {s.reportingPeriodStart} to {s.reportingPeriodEnd}
                    </td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {formatInrFromPaise(s.spendPaise)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {s.impressions.toLocaleString('en-IN')} / {s.reach.toLocaleString('en-IN')} /{' '}
                      {s.clicks.toLocaleString('en-IN')}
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
    </div>
  );
}
