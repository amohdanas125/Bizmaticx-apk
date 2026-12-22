'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Briefcase,
  CalendarDays,
  CreditCard,
  FileText,
  MessageSquare,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { useState } from 'react';
import {
  AnimatedNumber,
  AnimatedProgressRing,
  CapsuleBarChart,
  DonutShareChart,
  MiniSparkline,
  MotionGlassCard,
  type CapsuleBarDatum,
  type DonutSlice,
} from '@/components/ui/GlassPrimitives';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';

type DashboardPeriod = 'all' | '12m' | '6m' | '3m';

const PERIOD_OPTIONS: { id: DashboardPeriod; label: string }[] = [
  { id: 'all', label: 'All (Live)' },
  { id: '12m', label: '12M' },
  { id: '6m', label: '6M' },
  { id: '3m', label: '3M' },
];

function computeMomDeltaPct(series: number[]): number | null {
  if (series.length < 2) return null;
  const prev = series[series.length - 2];
  const curr = series[series.length - 1];
  if (prev <= 0) return null;
  return Math.round(((curr - prev) / prev) * 100);
}

const formatInrRounded = (n: number) => formatInrFromPaise(Math.round(n));
const formatIntRounded = (n: number) => Math.round(n).toLocaleString('en-IN');

export interface AdminDashboardVisualProps {
  userName: string;
  username: string;
  roleLabel: string;
  isAdmin: boolean;
  todayIstDay: string;
  todayIstMonthWeekday: string;
  activeClientsCount: number;
  totalClientsCount: number;
  openTasksCount: number;
  tasksDueTodayCount: number;
  overdueTasksCount: number;
  upcomingShootsCount: number;
  activeSupportTicketsCount: number;
  pendingInvoicesCount: number;
  pendingContractsCount: number;
  submittedExpensesCount: number;
  billingSummary: {
    billedPaise: number;
    collectedPaise: number;
    outstandingPaise: number;
  } | null;
  overheadPaidPaise: number;
  includedAdSpendPaidPaise: number;
  operatingProfitPaise: number | null;
  netCollectedPaise: number;
  collectionPct: number;
  monthlyTrend: {
    month: string;
    billedPaise: number;
    collectedPaise: number;
  }[];
}

export function DashboardChartsBand(props: AdminDashboardVisualProps) {
  const {
    userName,
    username,
    roleLabel,
    isAdmin,
    todayIstDay,
    todayIstMonthWeekday,
    activeClientsCount,
    totalClientsCount,
    openTasksCount,
    tasksDueTodayCount,
    overdueTasksCount,
    upcomingShootsCount,
    activeSupportTicketsCount,
    pendingInvoicesCount,
    pendingContractsCount,
    submittedExpensesCount,
    billingSummary,
    overheadPaidPaise,
    includedAdSpendPaidPaise,
    operatingProfitPaise,
    netCollectedPaise,
    collectionPct,
    monthlyTrend,
  } = props;

  const [period, setPeriod] = useState<DashboardPeriod>('all');

  const scopedTrend =
    period === '3m'
      ? monthlyTrend.slice(-3)
      : period === '6m'
        ? monthlyTrend.slice(-6)
        : period === '12m'
          ? monthlyTrend.slice(-12)
          : monthlyTrend.slice(-6);

  const windowBilledPaise = scopedTrend.reduce((sum, m) => sum + m.billedPaise, 0);
  const windowCollectedPaise = scopedTrend.reduce((sum, m) => sum + m.collectedPaise, 0);
  const windowOutstandingPaise = Math.max(0, windowBilledPaise - windowCollectedPaise);

  const displayBilledPaise =
    period === 'all' ? (billingSummary?.billedPaise ?? 0) : windowBilledPaise;
  const displayCollectedPaise =
    period === 'all' ? (billingSummary?.collectedPaise ?? 0) : windowCollectedPaise;
  const displayOutstandingPaise =
    period === 'all' ? (billingSummary?.outstandingPaise ?? 0) : windowOutstandingPaise;
  const displayFocalPaise =
    period === 'all'
      ? operatingProfitPaise !== null
        ? operatingProfitPaise
        : (billingSummary?.collectedPaise ?? 0)
      : windowCollectedPaise;

  const displayCollectionPct =
    period === 'all'
      ? collectionPct
      : displayBilledPaise > 0
        ? Math.min(100, Math.round((displayCollectedPaise / displayBilledPaise) * 100))
        : 0;

  const billedSeries = scopedTrend.map((m) => m.billedPaise);
  const collectedSeries = scopedTrend.map((m) => m.collectedPaise);
  const pendingSeries = scopedTrend.map((m) => Math.max(0, m.billedPaise - m.collectedPaise));

  const billedDeltaPct = computeMomDeltaPct(billedSeries);
  const collectedDeltaPct = computeMomDeltaPct(collectedSeries);
  const retainerRatePct =
    totalClientsCount > 0 ? Math.round((activeClientsCount / totalClientsCount) * 100) : 100;

  const barData: CapsuleBarDatum[] = scopedTrend.map((m, idx) => ({
    label: m.month.slice(5), // MM
    value: m.collectedPaise,
    formattedValue: formatInrFromPaise(m.collectedPaise),
    secondaryValue: m.billedPaise,
    formattedSecondary: formatInrFromPaise(m.billedPaise),
    highlight: idx === scopedTrend.length - 1 || idx % 2 === 1,
  }));

  const donutSlices: DonutSlice[] = billingSummary
    ? [
        {
          label: 'Collected Cash',
          value: displayCollectedPaise,
          formattedValue: formatInrFromPaise(displayCollectedPaise),
          color: '#10b981',
        },
        {
          label: 'Outstanding Due',
          value: displayOutstandingPaise,
          formattedValue: formatInrFromPaise(displayOutstandingPaise),
          color: '#4f46e5',
        },
        {
          label: 'Overhead Paid',
          value: overheadPaidPaise,
          formattedValue: formatInrFromPaise(overheadPaidPaise),
          color: '#06b6d4',
        },
      ]
    : [];

  const agendaItems = [
    ...(isAdmin && pendingInvoicesCount > 0
      ? [{ label: `${pendingInvoicesCount} invoice(s) awaiting approval`, href: '/admin/invoices', tone: 'indigo' }]
      : []),
    ...(isAdmin && pendingContractsCount > 0
      ? [{ label: `${pendingContractsCount} contract proposal(s)`, href: '/admin/packages', tone: 'indigo' }]
      : []),
    ...(isAdmin && submittedExpensesCount > 0
      ? [{ label: `${submittedExpensesCount} expense payout(s) pending`, href: '/admin/expenses', tone: 'emerald' }]
      : []),
    ...(overdueTasksCount > 0
      ? [{ label: `${overdueTasksCount} overdue task(s)`, href: '/operations', tone: 'amber' }]
      : []),
    ...(upcomingShootsCount > 0
      ? [{ label: `${upcomingShootsCount} upcoming shoot(s)`, href: '/operations', tone: 'emerald' }]
      : []),
    ...(activeSupportTicketsCount > 0
      ? [{ label: `${activeSupportTicketsCount} active support ticket(s)`, href: '/support', tone: 'indigo' }]
      : []),
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Row 1: Hero Progress Card + Today Schedule Card (inspired by Dashboard V63) */}
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-12">
        <MotionGlassCard variant="hero" className="p-4 sm:p-6 md:p-7 lg:col-span-8">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center sm:gap-6">
            <div className="space-y-3">
              <span className="bmx-on-accent-text inline-flex items-center gap-1.5 rounded-full border border-current/25 bg-black/15 px-3 py-1 text-[11px] font-semibold">
                <Sparkles className="h-3 w-3" />
                Studio Command Pulse
              </span>
              <div>
                <h1 className="bmx-on-accent-text text-xl font-extrabold tracking-tight sm:text-3xl">
                  Welcome, {userName}
                </h1>
                <p className="bmx-on-accent-muted mt-1 text-xs sm:text-sm">
                  Signed in as{' '}
                  <span className="bmx-on-accent-text font-mono font-bold">@{username}</span> (
                  {roleLabel}) • {activeClientsCount} active retainers running smoothly.
                </p>
              </div>

              {isAdmin && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Link
                    href="/admin/invoices"
                    data-bmx-solid="true"
                    data-bmx-keep="true"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-bold text-slate-900 shadow-sm transition hover:opacity-95 sm:px-3.5"
                  >
                    <FileText className="h-3.5 w-3.5 text-indigo-700" data-bmx-keep="true" />
                    Issue Invoice
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                  <Link
                    href="/admin/reminders"
                    data-bmx-keep="true"
                    className="bmx-on-accent-text inline-flex items-center gap-1.5 rounded-xl border border-current/25 bg-black/15 px-3 py-2 text-xs font-semibold transition hover:bg-black/25 sm:px-3.5"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Auto-Dunning
                  </Link>
                  <Link
                    href="/admin/payments"
                    data-bmx-keep="true"
                    className="bmx-on-accent-text inline-flex items-center gap-1.5 rounded-xl border border-current/25 bg-black/15 px-3 py-2 text-xs font-semibold transition hover:bg-black/25 sm:px-3.5"
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    Record Payment
                  </Link>
                </div>
              )}
            </div>

            <div className="flex w-full flex-col items-center gap-2 self-center rounded-2xl border border-current/15 bg-black/15 px-4 py-3.5 backdrop-blur-md sm:w-auto sm:px-5 sm:py-4">
              <AnimatedProgressRing
                percentage={isAdmin ? displayCollectionPct : openTasksCount > 0 ? Math.max(15, 100 - overdueTasksCount * 10) : 100}
                label={isAdmin ? 'Collected' : 'On Track'}
              />
              {isAdmin && billingSummary && (
                <p className="bmx-on-accent-muted tabular-nums text-[11px] font-medium">
                  {formatInrFromPaise(displayCollectedPaise)} of{' '}
                  {formatInrFromPaise(displayBilledPaise)}
                </p>
              )}
            </div>
          </div>
        </MotionGlassCard>

        {/* Right Frosted Schedule & Action Card */}
        <MotionGlassCard delay={0.05} className="flex flex-col justify-between p-4 sm:p-5 lg:col-span-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-emerald-600 text-white shadow-md shadow-indigo-900/20">
                <span className="tabular-nums text-xl font-extrabold leading-none">
                  {todayIstDay}
                </span>
                <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-100">
                  {todayIstMonthWeekday}
                </span>
              </div>
              <div>
                <p className="text-sm font-extrabold text-slate-900">Studio Agenda</p>
                <p className="text-xs text-slate-500">
                  {tasksDueTodayCount} due today • {upcomingShootsCount} shoot(s)
                </p>
              </div>
            </div>
            <CalendarDays className="h-4 w-4 text-indigo-500" />
          </div>

          <div className="mt-4 space-y-2">
            {agendaItems.length === 0 ? (
              <div
                style={{
                  backgroundColor: 'var(--bmx-success-bg)',
                  color: 'var(--bmx-success-ink)',
                }}
                className="rounded-xl border border-transparent p-3 text-xs font-medium"
              >
                All approvals, shoots, and tickets are clear right now.
              </div>
            ) : (
              agendaItems.slice(0, 3).map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className="flex items-center justify-between rounded-xl border border-white/80 bg-white/75 px-3 py-2 text-xs font-semibold text-slate-800 transition hover:border-indigo-300 hover:bg-white"
                >
                  <span className="flex items-center gap-2 truncate">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                </Link>
              ))
            )}
          </div>
        </MotionGlassCard>
      </div>

      {/* Row 2: Bento Period Switcher + 4-Card KPI Strip with Animated Counts & Mini Sparklines */}
      {billingSummary && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--bmx-ink-muted)]">
                Financial Bento Overview
              </h2>
              <p className="text-[11px] text-[var(--bmx-ink-muted)]">
                {period === 'all'
                  ? 'Lifetime ledger totals with recent monthly cash curves'
                  : `Rolling ${scopedTrend.length}-month billing & collection window`}
              </p>
            </div>

            <div
              role="group"
              aria-label="Dashboard timeframe filter"
              className="bmx-neu-inset inline-flex items-center gap-1 rounded-xl p-1"
            >
              {PERIOD_OPTIONS.map((opt) => {
                const selected = period === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPeriod(opt.id)}
                    aria-pressed={selected}
                    className={`relative rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      selected
                        ? 'bmx-on-accent-text'
                        : 'text-[var(--bmx-ink-muted)] hover:text-[var(--bmx-ink)]'
                    }`}
                  >
                    {selected && (
                      <motion.span
                        layoutId="bmxPeriodPill"
                        transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                        style={{
                          background:
                            'linear-gradient(90deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                        }}
                        className="absolute inset-0 rounded-lg shadow-xs"
                      />
                    )}
                    <span className="relative z-10">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 min-[375px]:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            <MotionGlassCard delay={0.04} className="flex flex-col justify-between p-3.5 sm:p-5">
              <div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-[11px] font-semibold text-slate-500 sm:text-xs">
                    Active Clients
                  </span>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 sm:h-8 sm:w-8">
                    <Briefcase className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </div>
                </div>
                <div className="mt-2.5 flex items-baseline justify-between gap-2 sm:mt-3">
                  <AnimatedNumber
                    value={totalClientsCount}
                    format={formatIntRounded}
                    className="tabular-nums text-xl font-extrabold text-slate-900 sm:text-2xl"
                  />
                  <span className="inline-flex shrink-0 items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    {retainerRatePct}% active
                  </span>
                </div>
                <p className="mt-1 truncate text-[11px] font-medium text-emerald-700">
                  {activeClientsCount} active retainers
                </p>
              </div>
              <div className="mt-3">
                <div className="bmx-neu-inset h-2.5 w-full overflow-hidden rounded-full">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${retainerRatePct}%` }}
                    transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                    style={{
                      background:
                        'linear-gradient(90deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                    }}
                    className="h-full rounded-full"
                  />
                </div>
              </div>
            </MotionGlassCard>

            <MotionGlassCard delay={0.08} className="flex flex-col justify-between p-3.5 sm:p-5">
              <div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-[11px] font-semibold text-slate-500 sm:text-xs">
                    {period === 'all' ? 'Total Billed' : 'Period Billed'}
                  </span>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 sm:h-8 sm:w-8">
                    <FileText className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-1.5 sm:mt-3">
                  <AnimatedNumber
                    value={displayBilledPaise}
                    format={formatInrRounded}
                    className="bmx-amt-monthly tabular-nums truncate text-lg font-extrabold sm:text-2xl"
                  />
                  {billedDeltaPct !== null && (
                    <span
                      className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        billedDeltaPct >= 0
                          ? 'border border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border border-rose-200 bg-rose-50 text-rose-700'
                      }`}
                    >
                      {billedDeltaPct >= 0 ? (
                        <TrendingUp className="h-2.5 w-2.5" />
                      ) : (
                        <TrendingDown className="h-2.5 w-2.5" />
                      )}
                      {billedDeltaPct >= 0 ? `+${billedDeltaPct}%` : `${billedDeltaPct}%`}
                    </span>
                  )}
                </div>
                <p data-bmx-keep="true" className="bmx-amt-paid mt-1 truncate text-[11px] font-semibold">
                  Collected: {formatInrFromPaise(displayCollectedPaise)}
                </p>
              </div>
              <div className="mt-2">
                <MiniSparkline values={billedSeries} tone="sky" />
              </div>
            </MotionGlassCard>

            {/* Highlighted Focal Accent Card */}
            <MotionGlassCard
              delay={0.12}
              variant="indigo"
              className="flex flex-col justify-between p-3.5 sm:p-5"
            >
              <div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="bmx-on-accent-muted truncate text-[11px] font-semibold sm:text-xs">
                    {period === 'all' && operatingProfitPaise !== null
                      ? 'Operating Profit'
                      : 'Collected Cash'}
                  </span>
                  <div className="bmx-on-accent-text flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-black/15 sm:h-8 sm:w-8">
                    <TrendingUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-1.5 sm:mt-3">
                  <AnimatedNumber
                    value={displayFocalPaise}
                    format={formatInrRounded}
                    className="bmx-on-accent-text tabular-nums truncate text-lg font-extrabold sm:text-2xl"
                  />
                  {collectedDeltaPct !== null ? (
                    <span className="bmx-on-accent-text inline-flex items-center gap-0.5 rounded-full border border-current/25 bg-black/15 px-1.5 py-0.5 text-[10px] font-bold">
                      {collectedDeltaPct >= 0 ? `+${collectedDeltaPct}% MoM` : `${collectedDeltaPct}% MoM`}
                    </span>
                  ) : (
                    <span className="bmx-on-accent-text inline-flex rounded-full border border-current/25 bg-black/15 px-1.5 py-0.5 text-[10px] font-semibold">
                      {displayCollectionPct}% ratio
                    </span>
                  )}
                </div>
                <p className="bmx-on-accent-muted mt-1 truncate text-[11px]">
                  {period === 'all'
                    ? `Net ${formatInrFromPaise(netCollectedPaise)} − Ads ${formatInrFromPaise(includedAdSpendPaidPaise)} − Overhead ${formatInrFromPaise(overheadPaidPaise)}`
                    : `Collected across ${scopedTrend.length} month window`}
                </p>
              </div>
              <div className="mt-2">
                <MiniSparkline values={collectedSeries} tone="light" />
              </div>
            </MotionGlassCard>

            <MotionGlassCard delay={0.16} className="flex flex-col justify-between p-3.5 sm:p-5">
              <div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-[11px] font-semibold text-slate-500 sm:text-xs">
                    Outstanding Due
                  </span>
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 sm:h-8 sm:w-8">
                    <CreditCard className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </div>
                </div>
                <div className="mt-2.5 flex items-baseline justify-between gap-1.5 sm:mt-3">
                  <AnimatedNumber
                    value={displayOutstandingPaise}
                    format={formatInrRounded}
                    className="bmx-amt-unpaid tabular-nums truncate text-lg font-extrabold sm:text-2xl"
                  />
                  <span className="inline-flex shrink-0 rounded-full border border-indigo-200/80 bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                    {Math.max(0, 100 - displayCollectionPct)}% due
                  </span>
                </div>
                <Link
                  href="/admin/reminders"
                  className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:underline"
                >
                  Notify until paid →
                </Link>
              </div>
              <div className="mt-2">
                <MiniSparkline values={pendingSeries} tone="indigo" />
              </div>
            </MotionGlassCard>
          </div>
        </div>
      )}

      {/* Row 3: Interactive Capsule Revenue Chart + Cash Donut (tap or hover bars) */}
      {isAdmin && billingSummary && (
        <div className="grid gap-4 sm:gap-5 lg:grid-cols-12">
          <MotionGlassCard delay={0.1} className="p-4 sm:p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Monthly Cash Flow</h2>
                <p className="text-xs text-slate-500">
                  Last {scopedTrend.length} months cash collected (tap or hover bars)
                </p>
              </div>
              <span className="tabular-nums rounded-full bg-indigo-50 px-3 py-1 text-xs font-extrabold text-indigo-800 ring-1 ring-indigo-200/70">
                {formatInrFromPaise(displayCollectedPaise)}
              </span>
            </div>
            <CapsuleBarChart data={barData} />
          </MotionGlassCard>

          <MotionGlassCard delay={0.14} className="flex flex-col justify-between p-4 sm:p-6 lg:col-span-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-slate-900">Receivables & Margin</h2>
                <p className="text-xs text-slate-500">Cash collected vs pending & overhead</p>
              </div>
              <Link
                href="/admin/analytics"
                className="text-xs font-bold text-indigo-700 hover:underline"
              >
                Full View →
              </Link>
            </div>
            <DonutShareChart
              slices={donutSlices}
              centerValue={`${displayCollectionPct}%`}
              centerLabel="Collected"
            />
          </MotionGlassCard>
        </div>
      )}
    </div>
  );
}
