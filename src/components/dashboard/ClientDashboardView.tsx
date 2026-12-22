'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import {
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Clapperboard,
  CreditCard,
  Download,
  LifeBuoy,
  Lock,
  Package,
  ShieldCheck,
} from 'lucide-react';
import {
  AnimatedNumber,
  AnimatedProgressRing,
  MotionGlassCard,
} from '@/components/ui/GlassPrimitives';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';

const formatInrRounded = (n: number) => formatInrFromPaise(Math.round(n));

export function ClientDashboardView({
  businessName,
  contactName,
  username,
  todayIstDay,
  todayIstMonthWeekday,
  activeContract,
  outstandingPaise,
  totalPaidPaise,
  totalBilledPaise,
  nextDueDate,
  inProgressWorkItemsCount,
  pendingClientReviewCount,
  openTicketsCount,
  latestPaidBill = null,
}: {
  businessName: string;
  contactName: string;
  username: string;
  todayIstDay: string;
  todayIstMonthWeekday: string;
  activeContract: {
    packageName: string;
    displayStatus: string;
    netPricePaise: number;
    endDate: string;
  } | null;
  outstandingPaise: number;
  totalPaidPaise: number;
  totalBilledPaise: number;
  nextDueDate: string | null;
  inProgressWorkItemsCount: number;
  pendingClientReviewCount: number;
  openTicketsCount: number;
  latestPaidBill?: {
    id: string;
    invoiceNo: string;
    paidPaise: number;
  } | null;
}) {
  const paidPct =
    totalBilledPaise > 0
      ? Math.min(100, Math.round((totalPaidPaise / totalBilledPaise) * 100))
      : 100;

  return (
    <div className="mx-auto max-w-6xl space-y-4 sm:space-y-5">
      {/* Top Client Studio Hero + Date/Balance Card */}
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-12">
        <MotionGlassCard variant="hero" className="p-4 sm:p-6 md:p-7 lg:col-span-8">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center sm:gap-6">
            <div className="space-y-3">
              <div className="bmx-on-accent-text inline-flex items-center gap-2 rounded-full border border-current/25 bg-black/15 px-3 py-1 text-xs font-semibold">
                <Lock className="h-3.5 w-3.5" />
                Tenant Isolation Active
              </div>
              <h1 className="bmx-on-accent-text text-xl font-extrabold tracking-tight sm:text-3xl">
                Welcome, {businessName}
              </h1>
              <p className="bmx-on-accent-muted text-xs sm:text-sm">
                Contact: <span className="bmx-on-accent-text font-semibold">{contactName}</span> •
                Signed in as <span className="bmx-on-accent-text font-mono font-bold">@{username}</span>
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link
                  href="/my-payments"
                  data-bmx-solid="true"
                  data-bmx-keep="true"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-slate-900 shadow-sm transition hover:opacity-95 sm:px-4"
                >
                  {outstandingPaise > 0 ? 'Pay Balance Now' : 'View Invoices & Receipts'}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/my-work"
                  data-bmx-keep="true"
                  className="bmx-on-accent-text inline-flex items-center gap-1.5 rounded-xl border border-current/25 bg-black/15 px-3 py-2 text-xs font-semibold transition hover:bg-black/25 sm:px-3.5"
                >
                  Review Deliverables ({pendingClientReviewCount})
                </Link>
              </div>
            </div>

            <div className="flex w-full flex-col items-center gap-2 self-center rounded-2xl border border-current/15 bg-black/15 px-4 py-3.5 backdrop-blur-md sm:w-auto sm:px-5 sm:py-4">
              <AnimatedProgressRing percentage={paidPct} label="Settled" />
              <p className="bmx-on-accent-muted tabular-nums text-[11px] font-medium">
                Paid {formatInrFromPaise(totalPaidPaise)}
              </p>
            </div>
          </div>
        </MotionGlassCard>

        <MotionGlassCard delay={0.06} className="flex flex-col justify-between p-4 sm:p-5 lg:col-span-4">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 flex-col items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-emerald-600 text-white shadow-md">
                <span className="tabular-nums text-xl font-extrabold leading-none">
                  {todayIstDay}
                </span>
                <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-100">
                  {todayIstMonthWeekday}
                </span>
              </div>
              <div>
                <p className="text-sm font-extrabold text-slate-900">Account Billing</p>
                <p className="text-xs text-slate-500">
                  {nextDueDate ? `Next due ${nextDueDate}` : 'All dues current'}
                </p>
              </div>
            </div>
            <CalendarDays className="h-4 w-4 text-indigo-500" />
          </div>

          <div className="mt-4 rounded-2xl border border-indigo-100 bg-white/80 p-4">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Unpaid Balance Due
                </p>
                <span data-bmx-keep="true" className="bmx-stat-paid bmx-amt-paid rounded-full border px-2 py-0.5 text-[10px] font-bold">
                  {paidPct}% paid ({formatInrFromPaise(totalPaidPaise)})
                </span>
              </div>
              <p data-bmx-keep="true" className="bmx-amt-unpaid tabular-nums mt-1 text-2xl font-extrabold">
                <AnimatedNumber value={outstandingPaise} format={formatInrRounded} />
              </p>
            <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-indigo-100/80">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${paidPct}%` }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-emerald-500"
              />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <Link
                href="/my-payments"
                className="inline-flex items-center gap-1 text-xs font-bold text-indigo-700 hover:underline"
              >
                Open Invoices &amp; UTR Upload →
              </Link>
              {latestPaidBill && (
                <a
                  href={`/api/invoices/${latestPaidBill.id}/pdf`}
                  className="bmx-neu-pill inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[11px] font-bold text-[var(--bmx-accent-ink)] transition hover:opacity-90"
                >
                  <Download className="h-3 w-3" /> Paid Bill ({latestPaidBill.invoiceNo})
                </a>
              )}
            </div>
          </div>
        </MotionGlassCard>
      </div>

      {/* Client Portal Workspace Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
        <MotionGlassCard delay={0.04} className="p-4 sm:p-5">
          <Link href="/my-package" className="group block">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
                <Package className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-indigo-600" />
            </div>
            <h2 className="mt-4 font-bold text-slate-900">
              {activeContract ? activeContract.packageName : 'My Package & Services'}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              {activeContract ? (
                <>
                  {activeContract.displayStatus} •{' '}
                  <span data-bmx-keep="true" className="bmx-amt-monthly font-bold">
                    {formatInrFromPaise(activeContract.netPricePaise)}/mo
                  </span>{' '}
                  • Ends {activeContract.endDate}
                </>
              ) : (
                'View package status and request services'
              )}
            </p>
          </Link>
        </MotionGlassCard>

        <MotionGlassCard delay={0.08} variant="indigo" className="p-5">
          <Link href="/my-payments" className="group block">
            <div className="flex items-start justify-between">
              <div className="bmx-on-accent-text flex h-11 w-11 items-center justify-center rounded-2xl bg-black/15">
                <CreditCard className="h-5 w-5" />
              </div>
              <ArrowUpRight className="bmx-on-accent-muted h-4 w-4 transition" />
            </div>
            <h2 className="bmx-on-accent-text tabular-nums mt-4 font-bold">
              Outstanding: {formatInrFromPaise(outstandingPaise)}
            </h2>
            <p className="bmx-on-accent-muted mt-1 text-xs">
              Paid {formatInrFromPaise(totalPaidPaise)}
              {nextDueDate ? ` • Next due ${nextDueDate}` : ''}
            </p>
          </Link>
        </MotionGlassCard>

        <MotionGlassCard delay={0.12} className="p-5">
          <Link href="/my-work" className="group block">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                <Clapperboard className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-indigo-600" />
            </div>
            <h2 className="mt-4 font-bold text-slate-900">
              Work & Files ({inProgressWorkItemsCount} active)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              {pendingClientReviewCount} awaiting review • Track drafts & approve
            </p>
          </Link>
        </MotionGlassCard>

        <MotionGlassCard delay={0.16} className="p-5">
          <Link href="/my-reports" className="group block">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                <BarChart3 className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-indigo-600" />
            </div>
            <h2 className="mt-4 font-bold text-slate-900">Monthly Reports</h2>
            <p className="mt-1 text-xs text-slate-600">
              Monthly deliverables & billing summary PDF
            </p>
          </Link>
        </MotionGlassCard>

        <MotionGlassCard delay={0.2} className="p-5">
          <Link href="/my-support" className="group block">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                <LifeBuoy className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-indigo-600" />
            </div>
            <h2 className="mt-4 font-bold text-slate-900">Support ({openTicketsCount} active)</h2>
            <p className="mt-1 text-xs text-slate-600">
              Open help requests & track team replies
            </p>
          </Link>
        </MotionGlassCard>

        <MotionGlassCard delay={0.24} className="p-5">
          <Link href="/settings/security" className="group block">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition group-hover:text-indigo-600" />
            </div>
            <h2 className="mt-4 font-bold text-slate-900">Account Security</h2>
            <p className="mt-1 text-xs text-slate-600">Update your login password & MFA</p>
          </Link>
        </MotionGlassCard>
      </div>
    </div>
  );
}
