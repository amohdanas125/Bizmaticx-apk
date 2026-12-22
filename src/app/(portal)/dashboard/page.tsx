import Link from 'next/link';
import {
  ArrowUpRight,
  BarChart3,
  Briefcase,
  CalendarCheck,
  Clapperboard,
  Clock,
  CreditCard,
  FileText,
  FolderOpen,
  LifeBuoy,
  MessageSquare,
  ShieldCheck,
  Target,
  Users,
  Wallet,
} from 'lucide-react';
import { ClientDashboardView } from '@/components/dashboard/ClientDashboardView';
import { DashboardChartsBand } from '@/components/dashboard/DashboardChartsBand';
import { getDb } from '@/db';
import { getExecutiveAnalytics } from '@/modules/advanced-analytics/service';
import {
  getBillingSummary,
  getClientBillingPortalView,
  listInvoices,
} from '@/modules/billing-payments/service';
import { getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import {
  getClientPackageView,
  listClients,
  listContractRequests,
  listContracts,
} from '@/modules/clients-packages/service';
import { computeOperatingProfitReceivedBasis } from '@/modules/expenses-ledger/calculations';
import { getExpenseSummary, listExpenses } from '@/modules/expenses-ledger/service';
import { requirePortalAuth } from '@/modules/identity-access/auth-server';
import { getCrmSummary } from '@/modules/crm-leads/service';
import { getOperationsSummary } from '@/modules/operations-shoots/service';
import { listSupportTickets } from '@/modules/support-notifications/service';
import { getWorkSummary } from '@/modules/work-storage/service';

export const dynamic = 'force-dynamic';

function formatIstBadgeParts(todayIso: string) {
  const [y, m, d] = todayIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  return {
    day: String(d).padStart(2, '0'),
    monthWeekday: `${months[dt.getUTCMonth()]} • ${weekdays[dt.getUTCDay()]}`,
  };
}

export default async function DashboardPage() {
  const ctx = await requirePortalAuth();
  const db = getDb();
  const isAdmin = ctx.role === 'super_admin' || ctx.role === 'admin_manager';
  const istBadge = formatIstBadgeParts(getIstTodayIso());

  if (ctx.role === 'client') {
    const [pkgView, billingView, workSummary, supportTickets] = await Promise.all([
      getClientPackageView(db, ctx),
      getClientBillingPortalView(db, ctx),
      getWorkSummary(db, ctx),
      listSupportTickets(db, ctx),
    ]);
    const active = pkgView.activeContract;
    const openTicketsCount = supportTickets.filter(
      (t) => t.status !== 'resolved' && t.status !== 'closed',
    ).length;
    const paidBillCandidate =
      billingView.invoices.find(
        (i) => i.status === 'paid' || (i.paidPaise > 0 && i.outstandingPaise === 0),
      ) ??
      billingView.invoices.find((i) => i.paidPaise > 0) ??
      null;

    return (
      <ClientDashboardView
        businessName={pkgView.client.businessName}
        contactName={pkgView.client.contactName}
        username={ctx.username}
        todayIstDay={istBadge.day}
        todayIstMonthWeekday={istBadge.monthWeekday}
        activeContract={
          active
            ? {
                packageName: active.packageName,
                displayStatus: active.displayStatus,
                netPricePaise: active.netPricePaise,
                endDate: active.endDate,
              }
            : null
        }
        outstandingPaise={billingView.outstandingPaise}
        totalPaidPaise={billingView.totalPaidPaise}
        totalBilledPaise={billingView.totalBilledPaise}
        nextDueDate={billingView.nextDueDate}
        inProgressWorkItemsCount={workSummary.inProgressWorkItemsCount}
        pendingClientReviewCount={workSummary.pendingClientReviewCount}
        openTicketsCount={openTicketsCount}
        latestPaidBill={
          paidBillCandidate
            ? {
                id: paidBillCandidate.id,
                invoiceNo: paidBillCandidate.invoiceNo,
                paidPaise: paidBillCandidate.paidPaise,
              }
            : null
        }
      />
    );
  }

  const [
    clientsRes,
    pendingContracts,
    requests,
    billingSummary,
    pendingInvoices,
    expenseSummary,
    submittedExpenses,
    workSummary,
    crmSummary,
    opsSummary,
    supportTickets,
    execAnalytics,
  ] = await Promise.all([
    listClients(db, ctx, { pageSize: 100 }),
    isAdmin ? listContracts(db, ctx, { pendingApprovalOnly: true }) : Promise.resolve([]),
    isAdmin ? listContractRequests(db, ctx) : Promise.resolve([]),
    isAdmin ? getBillingSummary(db, ctx) : Promise.resolve(null),
    isAdmin ? listInvoices(db, ctx, { pendingApprovalOnly: true }) : Promise.resolve([]),
    isAdmin ? getExpenseSummary(db, ctx) : Promise.resolve(null),
    isAdmin ? listExpenses(db, ctx, { approvalStatus: 'submitted' }) : Promise.resolve([]),
    getWorkSummary(db, ctx),
    isAdmin ? getCrmSummary(db, ctx) : Promise.resolve(null),
    getOperationsSummary(db, ctx),
    listSupportTickets(db, ctx),
    isAdmin ? getExecutiveAnalytics(db, ctx, 12) : Promise.resolve(null),
  ]);

  const activeSupportTicketsCount = supportTickets.filter(
    (t) => t.status === 'open' || t.status === 'in_progress',
  ).length;

  const activeClientsCount = clientsRes.items.filter((c) => c.status === 'active').length;
  const openRequestsCount = requests.filter((r) => r.status === 'open').length;
  const profit =
    billingSummary && expenseSummary
      ? computeOperatingProfitReceivedBasis({
          collectedPaise: billingSummary.collectedPaise,
          refundedPaise: billingSummary.refundedPaise,
          includedAdSpendPaidPaise: expenseSummary.clientIncludedAdSpendPaidPaise,
          overheadPaidPaise: expenseSummary.overheadPaidPaise,
        })
      : null;

  const collectionPct =
    billingSummary && billingSummary.billedPaise > 0
      ? Math.min(100, Math.round((billingSummary.collectedPaise / billingSummary.billedPaise) * 100))
      : 0;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <DashboardChartsBand
        userName={ctx.name}
        username={ctx.username}
        roleLabel={ctx.role.replace('_', ' ')}
        isAdmin={isAdmin}
        todayIstDay={istBadge.day}
        todayIstMonthWeekday={istBadge.monthWeekday}
        activeClientsCount={activeClientsCount}
        totalClientsCount={clientsRes.pagination.totalItems}
        openTasksCount={opsSummary.openTasksCount}
        tasksDueTodayCount={opsSummary.tasksDueTodayCount}
        overdueTasksCount={opsSummary.overdueTasksCount}
        upcomingShootsCount={opsSummary.upcomingShootsCount}
        activeSupportTicketsCount={activeSupportTicketsCount}
        pendingInvoicesCount={pendingInvoices.length}
        pendingContractsCount={pendingContracts.length}
        submittedExpensesCount={submittedExpenses.length}
        billingSummary={
          billingSummary
            ? {
                billedPaise: billingSummary.billedPaise,
                collectedPaise: billingSummary.collectedPaise,
                outstandingPaise: billingSummary.outstandingPaise,
              }
            : null
        }
        overheadPaidPaise={expenseSummary?.overheadPaidPaise ?? 0}
        includedAdSpendPaidPaise={expenseSummary?.clientIncludedAdSpendPaidPaise ?? 0}
        operatingProfitPaise={profit?.estimatedOperatingProfitPaise ?? null}
        netCollectedPaise={profit?.netCollectedPaise ?? billingSummary?.collectedPaise ?? 0}
        collectionPct={collectionPct}
        monthlyTrend={
          execAnalytics?.monthlyTrend.map((m) => ({
            month: m.month,
            billedPaise: m.billedPaise,
            collectedPaise: m.collectedPaise,
          })) ?? []
        }
      />

      {/* Agency Workspaces Grid */}
      <section className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[var(--bmx-ink-muted)]">
            Studio Workspaces
          </h2>
          {isAdmin && (
            <Link
              href="/admin/analytics"
              className="text-xs font-bold text-[var(--bmx-accent-ink)] hover:underline"
            >
              Executive Analytics →
            </Link>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Link href="/admin/clients" className="bmx-card-interactive group p-5">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
                <Briefcase className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
            </div>
            <h3 className="mt-4 font-bold text-slate-900">
              Clients ({clientsRes.pagination.totalItems})
            </h3>
            <p className="mt-1 text-xs text-slate-500">{activeClientsCount} active accounts</p>
          </Link>

          {isAdmin && crmSummary && (
            <Link href="/admin/leads" className="bmx-card-interactive group p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 ring-1 ring-amber-100">
                  <Target className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">
                Leads / CRM ({crmSummary.totalOpenLeads} open)
              </h3>
              <p className="mt-1 text-xs text-slate-500">
                {crmSummary.newLeadsCount} new • {crmSummary.followUpsDueCount} follow-ups due
              </p>
            </Link>
          )}

          <Link href="/work" className="bmx-card-interactive group p-5">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-50 text-violet-600 ring-1 ring-violet-100">
                <Clapperboard className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
            </div>
            <h3 className="mt-4 font-bold text-slate-900">
              Work Studio ({workSummary.inProgressWorkItemsCount} active)
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {workSummary.activeProjectsCount} projects • {workSummary.pendingClientReviewCount} in
              review
            </p>
          </Link>

          <Link href="/operations" className="bmx-card-interactive group p-5">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700 ring-1 ring-emerald-100">
                <CalendarCheck className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
            </div>
            <h3 className="mt-4 font-bold text-slate-900">
              Tasks & Shoots ({opsSummary.openTasksCount} open)
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {opsSummary.tasksDueTodayCount} due today • {opsSummary.overdueTasksCount} overdue •{' '}
              {opsSummary.upcomingShootsCount} shoots
            </p>
          </Link>

          <Link href="/files" className="bmx-card-interactive group p-5">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-50 text-teal-600 ring-1 ring-teal-100">
                <FolderOpen className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
            </div>
            <h3 className="mt-4 font-bold text-slate-900">Client Files Vault</h3>
            <p className="mt-1 text-xs text-slate-500">Reels, creatives, brand assets & proofs</p>
          </Link>

          <Link href="/support" className="bmx-card-interactive group p-5">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                <LifeBuoy className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
            </div>
            <h3 className="mt-4 font-bold text-slate-900">
              Support Desk ({activeSupportTicketsCount} active)
            </h3>
            <p className="mt-1 text-xs text-slate-500">Client tickets, internal notes & replies</p>
          </Link>

          {isAdmin && (
            <Link href="/admin/invoices" className="bmx-card-interactive group p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
                  <FileText className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">
                Invoices ({pendingInvoices.length} pending)
              </h3>
              <p className="mt-1 text-xs text-slate-500">Issue Non-GST invoices & PDFs</p>
            </Link>
          )}

          {isAdmin && (
            <Link href="/admin/payments" className="bmx-card-interactive group p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                  <CreditCard className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">Payments & Aging</h3>
              <p className="mt-1 text-xs text-slate-500">Record payments, proofs & credit notes</p>
            </Link>
          )}

          {isAdmin && (
            <Link href="/admin/reminders" className="bmx-card-interactive group p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                  <MessageSquare className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">Auto-Payment Reminders</h3>
              <p className="mt-1 text-xs text-slate-500">
                Dunning schedule, WhatsApp & Email queue
              </p>
            </Link>
          )}

          {isAdmin && (
            <Link href="/admin/expenses" className="bmx-card-interactive group p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                  <Wallet className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">
                Expenses ({submittedExpenses.length} awaiting)
              </h3>
              <p className="mt-1 text-xs text-slate-500">Overhead, payouts & receipt proofs</p>
            </Link>
          )}

          {isAdmin && (
            <Link href="/admin/reports" className="bmx-card-interactive group p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                  <BarChart3 className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">P&L & Financial Reports</h3>
              <p className="mt-1 text-xs text-slate-500">Cash flow, client profit & exports</p>
            </Link>
          )}

          {isAdmin && (
            <Link href="/admin/packages" className="bmx-card-interactive group p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 ring-1 ring-amber-100">
                  <Clock className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">
                Contract Approvals ({pendingContracts.length})
              </h3>
              <p className="mt-1 text-xs text-slate-500">{openRequestsCount} open client requests</p>
            </Link>
          )}

          {isAdmin && (
            <Link href="/admin/users" className="bmx-card-interactive group p-5">
              <div className="flex items-start justify-between">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-700 ring-1 ring-slate-200">
                  <Users className="h-5 w-5" />
                </div>
                <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
              </div>
              <h3 className="mt-4 font-bold text-slate-900">Users & Logins</h3>
              <p className="mt-1 text-xs text-slate-500">Create Client & Staff logins</p>
            </Link>
          )}

          <Link href="/settings/security" className="bmx-card-interactive group p-5">
            <div className="flex items-start justify-between">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-600" />
            </div>
            <h3 className="mt-4 font-bold text-slate-900">Security & MFA</h3>
            <p className="mt-1 text-xs text-slate-500">
              {ctx.mfaEnabled ? 'MFA Enabled' : 'Set password & Authenticator MFA'}
            </p>
          </Link>
        </div>
      </section>
    </div>
  );
}
