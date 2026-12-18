'use client';

import { useState } from 'react';
import { Check, Eye, FileUp, Plus, RefreshCw, Send, Wallet, X } from 'lucide-react';
import { formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import { PAYMENT_MODES, type PaymentMode } from '@/modules/billing-payments/types';
import type { ExpenseSummaryMetrics } from '@/modules/expenses-ledger/contracts';
import {
  EXPENSE_CATEGORIES,
  EXPENSE_SCOPES,
  RECURRENCE_INTERVALS,
  type ExpenseApprovalStatus,
  type ExpenseCategory,
  type ExpenseRecord,
  type ExpenseScope,
  type RecurrenceInterval,
} from '@/modules/expenses-ledger/types';
import type { Role } from '@/modules/identity-access/types';

export interface SerializedExpense
  extends Omit<ExpenseRecord, 'submittedAt' | 'approvedAt' | 'createdAt' | 'updatedAt'> {
  submittedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ClientOption {
  id: string;
  businessName: string;
}

const STATUS_STYLE: Record<ExpenseApprovalStatus, string> = {
  draft: 'bg-slate-100 text-slate-700',
  submitted: 'bg-amber-50 text-amber-800',
  approved: 'bg-sky-50 text-sky-700',
  paid: 'bg-emerald-50 text-emerald-700',
  rejected: 'bg-rose-50 text-rose-700',
};

const SCOPE_LABELS: Record<ExpenseScope, string> = {
  company_overhead: 'Company Overhead',
  client_reimbursable: 'Client Reimbursable',
  client_included_ad_spend: 'Bundled Client Ad Spend',
};

export function ExpensesManager({
  initialExpenses,
  initialSummary,
  clients,
  currentUserRole,
}: {
  initialExpenses: SerializedExpense[];
  initialSummary: ExpenseSummaryMetrics;
  clients: ClientOption[];
  currentUserRole: Role;
}) {
  const [expensesList, setExpensesList] = useState<SerializedExpense[]>(initialExpenses);
  const [summary, setSummary] = useState<ExpenseSummaryMetrics>(initialSummary);
  const [filterCategory, setFilterCategory] = useState('');
  const [filterScope, setFilterScope] = useState('');

  const isOwner = currentUserRole === 'super_admin';
  const availableCategories = isOwner
    ? EXPENSE_CATEGORIES
    : EXPENSE_CATEGORIES.filter((c) => c !== 'salaries');

  const [category, setCategory] = useState<ExpenseCategory>('freelancers');
  const [expenseScope, setExpenseScope] = useState<ExpenseScope>('company_overhead');
  const [amountRupees, setAmountRupees] = useState('');
  const [expenseDate, setExpenseDate] = useState(getIstTodayIso());
  const [paidTo, setPaidTo] = useState('');
  const [mode, setMode] = useState<PaymentMode>('upi');
  const [reference, setReference] = useState('');
  const [clientId, setClientId] = useState('');
  const [projectTag, setProjectTag] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurrenceInterval, setRecurrenceInterval] = useState<RecurrenceInterval>('monthly');
  const [initialStatus, setInitialStatus] = useState<'draft' | 'submitted' | 'approved' | 'paid'>(
    'submitted',
  );

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function refreshExpenses(nextCategory = filterCategory, nextScope = filterScope) {
    const params = new URLSearchParams();
    if (nextCategory) params.set('category', nextCategory);
    if (nextScope) params.set('expenseScope', nextScope);
    const res = await fetch(`/api/expenses?${params.toString()}`);
    if (res.ok) {
      const json = await res.json();
      const rows = json.data as SerializedExpense[];
      setExpensesList(rows);

      // Recompute live summary cards locally from refreshed list when unfiltered
      if (!nextCategory && !nextScope) {
        let overheadPaid = 0;
        let overheadPending = 0;
        let reimbPaid = 0;
        let adSpendPaid = 0;
        for (const r of rows) {
          if (r.approvalStatus === 'paid') {
            if (r.expenseScope === 'company_overhead') overheadPaid += r.amountPaise;
            else if (r.expenseScope === 'client_reimbursable') reimbPaid += r.amountPaise;
            else if (r.expenseScope === 'client_included_ad_spend') adSpendPaid += r.amountPaise;
          } else if (r.approvalStatus === 'approved' && r.expenseScope === 'company_overhead') {
            overheadPending += r.amountPaise;
          }
        }
        setSummary((prev) => ({
          ...prev,
          overheadPaidPaise: overheadPaid,
          overheadApprovedPendingPayPaise: overheadPending,
          clientReimbursablePaidPaise: reimbPaid,
          clientIncludedAdSpendPaidPaise: adSpendPaid,
        }));
      }
    }
  }

  async function handleCreateExpense(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      let receiptMeta: {
        receiptStorageKey?: string;
        receiptFilename?: string;
        receiptMimeType?: string;
      } = {};

      if (receiptFile) {
        const fd = new FormData();
        fd.append('file', receiptFile);
        const upRes = await fetch('/api/expenses/receipt-upload', {
          method: 'POST',
          body: fd,
        });
        const upJson = await upRes.json();
        if (!upRes.ok) {
          setError(upJson?.error?.message ?? 'Receipt upload failed');
          return;
        }
        receiptMeta = {
          receiptStorageKey: upJson.data.receiptStorageKey,
          receiptFilename: upJson.data.receiptFilename,
          receiptMimeType: upJson.data.receiptMimeType,
        };
      }

      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category,
          expenseScope,
          amountPaise: Math.round(Number(amountRupees || '0') * 100),
          expenseDate,
          paidTo,
          mode,
          reference: reference || null,
          clientId: expenseScope !== 'company_overhead' ? clientId : clientId || null,
          projectTag: projectTag || null,
          notes: notes || null,
          isRecurring,
          recurrenceInterval: isRecurring ? recurrenceInterval : null,
          initialStatus: isOwner
            ? initialStatus
            : initialStatus === 'draft'
              ? 'draft'
              : 'submitted',
          ...receiptMeta,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Failed to save expense');
        return;
      }

      setAmountRupees('');
      setPaidTo('');
      setReference('');
      setProjectTag('');
      setNotes('');
      setReceiptFile(null);
      setIsRecurring(false);
      setNotice('Expense recorded.');
      await refreshExpenses('', '');
      setFilterCategory('');
      setFilterScope('');
    } catch {
      setError('Network error while saving expense');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitDraft(expenseId: string) {
    setError(null);
    const res = await fetch(`/api/expenses/${expenseId}/submit`, { method: 'POST' });
    if (!res.ok) {
      const json = await res.json();
      setError(json?.error?.message ?? 'Failed to submit expense');
      return;
    }
    await refreshExpenses();
  }

  async function handleApproval(expenseId: string, decision: 'approve' | 'mark_paid' | 'reject') {
    setError(null);
    const res = await fetch(`/api/expenses/${expenseId}/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json?.error?.message ?? 'Approval update failed');
      return;
    }
    await refreshExpenses();
  }

  async function handleGenerateNext(expenseId: string) {
    setError(null);
    const res = await fetch(`/api/expenses/${expenseId}/generate-next`, { method: 'POST' });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to generate recurring expense');
      return;
    }
    setNotice(`Next cycle expense submitted for ${json.data.expenseDate}.`);
    await refreshExpenses();
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Company Overhead (Paid)</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {formatInrFromPaise(summary.overheadPaidPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Overhead Approved (Pending Pay)</p>
          <p className="mt-1 text-xl font-bold text-amber-700">
            {formatInrFromPaise(summary.overheadApprovedPendingPayPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Client Reimbursable (Paid)</p>
          <p className="mt-1 text-xl font-bold text-indigo-700">
            {formatInrFromPaise(summary.clientReimbursablePaidPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Bundled Client Ad Spend (Paid)</p>
          <p className="mt-1 text-xl font-bold text-sky-700">
            {formatInrFromPaise(summary.clientIncludedAdSpendPaidPaise)}
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wallet className="h-5 w-5 text-sky-600" />
            <h2 className="text-lg font-bold text-slate-900">Record Expense / Vendor Payout</h2>
          </div>
          {!isOwner && (
            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
              Salaries Owner-Only • Approvals Require Owner
            </span>
          )}
        </div>

        <form onSubmit={handleCreateExpense} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="ex-cat" className="mb-1 block text-xs font-medium text-slate-700">
              Category
            </label>
            <select
              id="ex-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {availableCategories.map((c) => (
                <option key={c} value={c}>
                  {c.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ex-scope" className="mb-1 block text-xs font-medium text-slate-700">
              Accounting Scope
            </label>
            <select
              id="ex-scope"
              value={expenseScope}
              onChange={(e) => setExpenseScope(e.target.value as ExpenseScope)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {EXPENSE_SCOPES.map((s) => (
                <option key={s} value={s}>
                  {SCOPE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ex-amt" className="mb-1 block text-xs font-medium text-slate-700">
              Amount (INR)
            </label>
            <input
              id="ex-amt"
              type="number"
              min="1"
              step="0.01"
              required
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
              placeholder="5000"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="ex-paid-to" className="mb-1 block text-xs font-medium text-slate-700">
              Vendor / Paid To
            </label>
            <input
              id="ex-paid-to"
              required
              value={paidTo}
              onChange={(e) => setPaidTo(e.target.value)}
              placeholder="e.g. Meta Ads, Studio, Freelancer"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="ex-date" className="mb-1 block text-xs font-medium text-slate-700">
              Expense Date (IST)
            </label>
            <input
              id="ex-date"
              type="date"
              required
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="ex-mode" className="mb-1 block text-xs font-medium text-slate-700">
              Payment Mode
            </label>
            <select
              id="ex-mode"
              value={mode}
              onChange={(e) => setMode(e.target.value as PaymentMode)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m.replace('_', ' ').toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ex-client" className="mb-1 block text-xs font-medium text-slate-700">
              Client Tag {expenseScope === 'company_overhead' ? '(Optional)' : '(Required)'}
            </label>
            <select
              id="ex-client"
              required={expenseScope !== 'company_overhead'}
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">None (General Agency)</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.businessName}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ex-ref" className="mb-1 block text-xs font-medium text-slate-700">
              Reference / UTR (Optional)
            </label>
            <input
              id="ex-ref"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="ex-status" className="mb-1 block text-xs font-medium text-slate-700">
              Initial Status
            </label>
            <select
              id="ex-status"
              value={initialStatus}
              onChange={(e) =>
                setInitialStatus(e.target.value as 'draft' | 'submitted' | 'approved' | 'paid')
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="submitted">Submitted (For Approval)</option>
              <option value="draft">Draft</option>
              {isOwner && <option value="approved">Approved</option>}
              {isOwner && <option value="paid">Paid Immediately</option>}
            </select>
          </div>

          <div>
            <label htmlFor="ex-proj" className="mb-1 block text-xs font-medium text-slate-700">
              Project / Shoot Tag (Optional)
            </label>
            <input
              id="ex-proj"
              value={projectTag}
              onChange={(e) => setProjectTag(e.target.value)}
              placeholder="e.g. Dec Shoot #1"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="ex-receipt" className="mb-1 block text-xs font-medium text-slate-700">
              Receipt Upload (JPEG / PNG / WebP / PDF, max 10 MB)
            </label>
            <div className="flex items-center gap-2">
              <FileUp className="h-4 w-4 text-slate-400" />
              <input
                id="ex-receipt"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(e) => setReceiptFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-slate-700"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
              <input
                type="checkbox"
                checked={isRecurring}
                onChange={(e) => setIsRecurring(e.target.checked)}
                className="rounded border-slate-300"
              />
              Recurring Expense
            </label>
            {isRecurring && (
              <select
                aria-label="Recurrence interval"
                value={recurrenceInterval}
                onChange={(e) => setRecurrenceInterval(e.target.value as RecurrenceInterval)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                {RECURRENCE_INTERVALS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Saving expense...' : 'Save Expense'}
            </button>
          </div>
        </form>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <h3 className="text-base font-semibold text-slate-900">
            Expenses Ledger ({expensesList.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Filter category"
              value={filterCategory}
              onChange={(e) => {
                const v = e.target.value;
                setFilterCategory(v);
                void refreshExpenses(v, filterScope);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Categories</option>
              {availableCategories.map((c) => (
                <option key={c} value={c}>
                  {c.replace('_', ' ')}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter scope"
              value={filterScope}
              onChange={(e) => {
                const v = e.target.value;
                setFilterScope(v);
                void refreshExpenses(filterCategory, v);
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="">All Scopes</option>
              {EXPENSE_SCOPES.map((s) => (
                <option key={s} value={s}>
                  {SCOPE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Payee / Date</th>
                <th className="px-4 py-3">Category / Scope</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {expensesList.map((ex) => (
                <tr key={ex.id}>
                  <td className="px-4 py-3 text-xs">
                    <p className="font-semibold text-slate-900">{ex.paidTo}</p>
                    <p className="text-slate-500">
                      {ex.expenseDate}
                      {ex.clientName ? ` • ${ex.clientName}` : ''}
                      {ex.projectTag ? ` • ${ex.projectTag}` : ''}
                    </p>
                    {ex.isRecurring && ex.nextDueDate && (
                      <p className="text-[11px] text-sky-700">
                        Recurring ({ex.recurrenceInterval}) • Next due: {ex.nextDueDate}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="font-medium capitalize text-slate-800">
                      {ex.category.replace('_', ' ')}
                    </p>
                    <p className="text-slate-500">{SCOPE_LABELS[ex.expenseScope]}</p>
                  </td>
                  <td className="px-4 py-3 font-semibold text-slate-900">
                    {formatInrFromPaise(ex.amountPaise)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[ex.approvalStatus]}`}
                    >
                      {ex.approvalStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {ex.receiptStorageKey && (
                        <a
                          href={`/api/expenses/${ex.id}/receipt`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs text-slate-700"
                        >
                          <Eye className="h-3 w-3" /> Receipt
                        </a>
                      )}
                      {(ex.approvalStatus === 'draft' || ex.approvalStatus === 'rejected') && (
                        <button
                          type="button"
                          onClick={() => handleSubmitDraft(ex.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700"
                        >
                          <Send className="h-3 w-3" /> Submit
                        </button>
                      )}
                      {isOwner && ex.approvalStatus === 'submitted' && (
                        <button
                          type="button"
                          onClick={() => handleApproval(ex.id, 'approve')}
                          className="inline-flex items-center gap-1 rounded bg-sky-700 px-2 py-1 text-xs font-semibold text-white"
                        >
                          <Check className="h-3 w-3" /> Approve
                        </button>
                      )}
                      {isOwner &&
                        (ex.approvalStatus === 'submitted' || ex.approvalStatus === 'approved') && (
                          <button
                            type="button"
                            onClick={() => handleApproval(ex.id, 'mark_paid')}
                            className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2 py-1 text-xs font-semibold text-white"
                          >
                            <Check className="h-3 w-3" /> Mark Paid
                          </button>
                        )}
                      {isOwner && ex.approvalStatus === 'submitted' && (
                        <button
                          type="button"
                          onClick={() => handleApproval(ex.id, 'reject')}
                          className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-xs font-semibold text-rose-700"
                        >
                          <X className="h-3 w-3" /> Reject
                        </button>
                      )}
                      {isOwner && ex.isRecurring && (
                        <button
                          type="button"
                          onClick={() => handleGenerateNext(ex.id)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-xs font-medium text-slate-700"
                        >
                          <RefreshCw className="h-3 w-3" /> Next Cycle
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
