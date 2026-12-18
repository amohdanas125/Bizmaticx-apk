'use client';

import { Activity, Building2, Play, Plus, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import {
  CapsuleBarChart,
  DonutShareChart,
  MotionGlassCard,
  type CapsuleBarDatum,
} from '@/components/ui/GlassPrimitives';
import {
  AUTOMATION_ACTION_MODES,
  AUTOMATION_RULE_TYPES,
  type AutomationActionMode,
  type AutomationRuleRecord,
  type AutomationRuleType,
  type ExecutiveAnalyticsReport,
} from '@/modules/advanced-analytics/types';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import type { Role } from '@/modules/identity-access/types';

export interface SerializedAutomationRule
  extends Omit<AutomationRuleRecord, 'lastRunAt' | 'createdAt' | 'updatedAt'> {
  lastRunAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const RULE_LABELS: Record<AutomationRuleType, string> = {
  invoice_overdue_digest: 'Invoice Overdue Digest',
  package_expiry_alert: 'Package Expiry Alert',
  lead_stale_followup: 'Stale Lead Follow-up Alert',
  task_overdue_digest: 'Overdue Task Digest',
};

export function ExecutiveAnalyticsManager({
  initialReport,
  initialRules,
  currentUserRole,
}: {
  initialReport: ExecutiveAnalyticsReport;
  initialRules: SerializedAutomationRule[];
  currentUserRole: Role;
}) {
  const isOwner = currentUserRole === 'super_admin';
  const [report, setReport] = useState<ExecutiveAnalyticsReport>(initialReport);
  const [rules, setRules] = useState<SerializedAutomationRule[]>(initialRules);
  const [months, setMonths] = useState<number>(initialReport.months);

  const [ruleName, setRuleName] = useState('');
  const [ruleType, setRuleType] = useState<AutomationRuleType>('invoice_overdue_digest');
  const [daysThreshold, setDaysThreshold] = useState('3');
  const [actionMode, setActionMode] = useState<AutomationActionMode>('reminder_draft_and_notification');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleMonthsChange(nextMonths: number) {
    setMonths(nextMonths);
    const res = await fetch(`/api/analytics/executive?months=${nextMonths}`);
    const json = await res.json();
    if (res.ok && json.data) {
      setReport(json.data);
    }
  }

  async function handleRunAutomation() {
    setBusyKey('run');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/automation/run', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Automation run failed');
        return;
      }
      const rRes = await fetch('/api/automation/rules');
      if (rRes.ok) setRules((await rRes.json()).data ?? []);
      setSuccessMsg(
        `Evaluated ${json.data.rulesEvaluated} rule(s): ${json.data.notificationsCreated} notification(s) & ${json.data.reminderDraftsGenerated} reminder draft(s) generated.`,
      );
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey('create-rule');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/automation/rules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: ruleName,
          ruleType,
          daysThreshold: Math.max(0, Math.round(Number(daysThreshold || '0'))),
          actionMode,
          isActive: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to create rule');
        return;
      }
      setRules((prev) => [...prev, json.data]);
      setRuleName('');
      setSuccessMsg('Automation rule created.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleToggleRule(rule: SerializedAutomationRule) {
    const res = await fetch(`/api/automation/rules/${rule.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isActive: !rule.isActive }),
    });
    const json = await res.json();
    if (res.ok) {
      setRules((prev) => prev.map((r) => (r.id === rule.id ? json.data : r)));
    }
  }

  const barData: CapsuleBarDatum[] = report.monthlyTrend.map((row, idx) => ({
    label: row.month.slice(5),
    value: row.collectedPaise,
    formattedValue: formatInrFromPaise(row.collectedPaise),
    secondaryValue: row.billedPaise,
    formattedSecondary: formatInrFromPaise(row.billedPaise),
    highlight: idx === report.monthlyTrend.length - 1 || idx % 2 === 1,
  }));

  const branchColors = ['#4f46e5', '#10b981', '#06b6d4', '#8b5cf6', '#f59e0b'];
  const totalBranchCollected = report.branches.reduce((s, b) => s + b.collectedPaise, 0);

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

      <div className="bmx-glass flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-extrabold text-slate-900">Executive Performance Window</p>
            <p className="text-xs text-slate-500">
              {report.includesSalaries
                ? 'Company-wide consolidated view (includes salaries)'
                : 'Scoped view (excludes salary ledger & other branches)'}
            </p>
          </div>
        </div>
        <select
          aria-label="Analytics months window"
          value={months}
          onChange={(e) => void handleMonthsChange(Number(e.target.value))}
          className="rounded-xl border border-slate-300/80 bg-white/90 px-3 py-1.5 text-xs font-semibold"
        >
          <option value={3}>Last 3 Months</option>
          <option value={6}>Last 6 Months</option>
          <option value={12}>Last 12 Months</option>
        </select>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MotionGlassCard variant="indigo" className="p-5">
          <p className="text-xs font-semibold text-indigo-100">Active Contracts Value</p>
          <p className="tabular-nums mt-2 text-2xl font-extrabold text-white">
            {formatInrFromPaise(report.renewals.activeValuePaise)}
          </p>
          <p className="mt-1 text-[11px] text-emerald-200">
            {report.renewals.activeContractsCount} active •{' '}
            {report.renewals.expiringWithin30DaysCount} renewing in 30d
          </p>
        </MotionGlassCard>

        <MotionGlassCard delay={0.05} className="p-5">
          <p className="text-xs font-semibold text-slate-500">CRM Funnel Conversion</p>
          <p className="tabular-nums mt-2 text-2xl font-extrabold text-emerald-700">
            {report.funnel.conversionRatePct}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {report.funnel.wonLeads} Won / {report.funnel.totalLeads} Leads • Pipeline{' '}
            {formatInrFromPaise(report.funnel.pipelineValuePaise)}
          </p>
        </MotionGlassCard>

        <MotionGlassCard delay={0.1} className="p-5">
          <p className="text-xs font-semibold text-slate-500">Task Delivery SLA</p>
          <p className="tabular-nums mt-2 text-2xl font-extrabold text-indigo-700">
            {report.sla.taskCompletionRatePct}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {report.sla.completedTasks}/{report.sla.totalTasks} done • {report.sla.overdueTasks}{' '}
            overdue
          </p>
        </MotionGlassCard>

        <MotionGlassCard delay={0.15} className="p-5">
          <p className="text-xs font-semibold text-slate-500">Shoot Confirmation Rate</p>
          <p className="tabular-nums mt-2 text-2xl font-extrabold text-slate-900">
            {report.sla.shootConfirmRatePct}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {report.sla.confirmedShoots}/{report.sla.totalShoots} confirmed • Avg{' '}
            {report.sla.avgWorkRevisions} revisions
          </p>
        </MotionGlassCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <MotionGlassCard className={`p-6 ${report.branches.length > 0 ? 'lg:col-span-7' : 'lg:col-span-12'}`}>
          <h2 className="text-base font-extrabold text-slate-900">
            Revenue Collection Visual ({report.months}M IST)
          </h2>
          <p className="text-xs text-slate-500">Hover any capsule bar to inspect collected vs billed</p>
          <CapsuleBarChart data={barData} />
        </MotionGlassCard>

        {report.branches.length > 0 && (
          <MotionGlassCard delay={0.08} className="flex flex-col justify-between p-6 lg:col-span-5">
            <div className="mb-3">
              <h2 className="text-base font-extrabold text-slate-900">Branch Share of Cash</h2>
              <p className="text-xs text-slate-500">Collections distribution across branches</p>
            </div>
            <DonutShareChart
              slices={report.branches.map((b, i) => ({
                label: b.name,
                value: b.collectedPaise,
                formattedValue: formatInrFromPaise(b.collectedPaise),
                color: branchColors[i % branchColors.length],
              }))}
              centerValue={formatInrFromPaise(totalBranchCollected)}
              centerLabel="Collected"
            />
          </MotionGlassCard>
        )}
      </div>

      <div className="bmx-glass overflow-hidden">
        <div className="border-b border-indigo-100/70 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Monthly Cash, Billing & Profit Trend ({report.months}M IST)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Month</th>
                <th className="px-4 py-3">Invoiced</th>
                <th className="px-4 py-3">Cash Collected</th>
                <th className="px-4 py-3">Expenses Paid</th>
                <th className="px-4 py-3">Operating Net (Cash Basis)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.monthlyTrend.map((row) => (
                <tr key={row.month}>
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                    {row.month}
                  </td>
                  <td className="px-4 py-2.5">{formatInrFromPaise(row.billedPaise)}</td>
                  <td className="px-4 py-2.5 font-semibold text-emerald-700">
                    {formatInrFromPaise(row.collectedPaise)}
                  </td>
                  <td className="px-4 py-2.5 text-rose-700">
                    {formatInrFromPaise(row.expensesPaidPaise)}
                  </td>
                  <td
                    className={`px-4 py-2.5 font-bold ${
                      row.operatingProfitPaise >= 0 ? 'text-slate-900' : 'text-rose-700'
                    }`}
                  >
                    {formatInrFromPaise(row.operatingProfitPaise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {report.branches.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
            <Building2 className="h-4 w-4 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">Branch Leaderboard</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Branch</th>
                  <th className="px-4 py-2.5">City</th>
                  <th className="px-4 py-2.5">Clients / Leads</th>
                  <th className="px-4 py-2.5">Billed</th>
                  <th className="px-4 py-2.5">Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.branches.map((b) => (
                  <tr key={b.branchId}>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {b.name} ({b.code})
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{b.city}</td>
                    <td className="px-4 py-2.5">
                      {b.clientsCount} clients • {b.leadsCount} leads
                    </td>
                    <td className="px-4 py-2.5">{formatInrFromPaise(b.billedPaise)}</td>
                    <td className="px-4 py-2.5 font-semibold text-emerald-700">
                      {formatInrFromPaise(b.collectedPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Activity className="h-5 w-5 text-violet-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Workflow Automation Rules Engine
              </h2>
              <p className="text-xs text-slate-500">
                Evaluate overdue invoices, expiring contracts, stale CRM leads & overdue tasks
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busyKey === 'run'}
            onClick={() => void handleRunAutomation()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {busyKey === 'run' ? 'Running...' : 'Run Automation Now'}
          </button>
        </div>

        {isOwner && (
          <form
            onSubmit={handleCreateRule}
            className="mb-4 grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-5"
          >
            <input
              required
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="New Rule Name"
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:col-span-2"
            />
            <select
              value={ruleType}
              onChange={(e) => setRuleType(e.target.value as AutomationRuleType)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {AUTOMATION_RULE_TYPES.map((rt) => (
                <option key={rt} value={rt}>
                  {RULE_LABELS[rt]}
                </option>
              ))}
            </select>
            <select
              value={actionMode}
              onChange={(e) => setActionMode(e.target.value as AutomationActionMode)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              {AUTOMATION_ACTION_MODES.map((am) => (
                <option key={am} value={am}>
                  {am.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
            <div className="flex gap-2">
              <input
                type="number"
                min="0"
                max="90"
                value={daysThreshold}
                onChange={(e) => setDaysThreshold(e.target.value)}
                aria-label="Days threshold"
                className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={busyKey === 'create-rule'}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          </form>
        )}

        <div className="space-y-2">
          {rules.map((r) => (
            <div
              key={r.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 text-xs"
            >
              <div>
                <p className="font-semibold text-slate-900">{r.name}</p>
                <p className="text-[11px] text-slate-500">
                  {RULE_LABELS[r.ruleType]} • Threshold: {r.daysThreshold}d • Mode:{' '}
                  {r.actionMode.replaceAll('_', ' ')}
                  {r.lastRunAt
                    ? ` • Last run ${new Date(r.lastRunAt).toLocaleString('en-IN')}`
                    : ''}
                </p>
              </div>
              {isOwner ? (
                <button
                  type="button"
                  onClick={() => void handleToggleRule(r)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                    r.isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {r.isActive ? 'Active' : 'Paused'}
                </button>
              ) : (
                <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-slate-700">
                  {r.isActive ? 'Active' : 'Paused'}
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
