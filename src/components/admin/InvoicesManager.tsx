'use client';

import { useState } from 'react';
import { Ban, BellOff, BellRing, Check, Download, FileText, Link2, Plus, X } from 'lucide-react';
import { addDaysIso, formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import type { InvoiceLineItemType, InvoiceStatus, InvoiceWithItems } from '@/modules/billing-payments/types';
import type { Role } from '@/modules/identity-access/types';

export interface SerializedInvoice
  extends Omit<InvoiceWithItems, 'approvedAt' | 'lastRemindedAt' | 'createdAt' | 'updatedAt'> {
  approvedAt: string | null;
  lastRemindedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ClientOption {
  id: string;
  businessName: string;
}

interface ContractOption {
  id: string;
  clientId: string;
  packageName: string;
  netPricePaise: number;
  includedAdBudgetPaise: number;
}

interface DraftLineItem {
  description: string;
  itemType: InvoiceLineItemType;
  quantity: number;
  unitPriceRupees: string;
}

const STATUS_STYLE: Record<InvoiceStatus, string> = {
  draft: 'bg-slate-100 text-slate-700',
  pending_owner_approval: 'bg-amber-50 text-amber-800',
  issued: 'bg-sky-50 text-sky-700',
  partially_paid: 'bg-indigo-50 text-indigo-700',
  paid: 'bg-emerald-50 text-emerald-700',
  cancelled: 'bg-rose-50 text-rose-700',
  refunded: 'bg-purple-50 text-purple-700',
};

export function InvoicesManager({
  initialInvoices,
  clients,
  contracts,
  currentUserRole,
}: {
  initialInvoices: SerializedInvoice[];
  clients: ClientOption[];
  contracts: ContractOption[];
  currentUserRole: Role;
}) {
  const [invoices, setInvoices] = useState<SerializedInvoice[]>(initialInvoices);
  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
  const [contractId, setContractId] = useState('');
  const [issueDate, setIssueDate] = useState(getIstTodayIso());
  const [dueDate, setDueDate] = useState(addDaysIso(getIstTodayIso(), 7));
  const [discountRupees, setDiscountRupees] = useState('0');
  const [notes, setNotes] = useState('');
  const [lineItems, setLineItems] = useState<DraftLineItem[]>([
    { description: 'Monthly Agency Package Fee', itemType: 'package_fee', quantity: 1, unitPriceRupees: '' },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isOwner = currentUserRole === 'super_admin';
  const clientContracts = contracts.filter((c) => c.clientId === clientId);
  const pendingInvoices = invoices.filter((i) => i.status === 'pending_owner_approval');

  function handleContractSelect(selectedId: string) {
    setContractId(selectedId);
    const ct = contracts.find((c) => c.id === selectedId);
    if (!ct) return;

    const adBudget = ct.includedAdBudgetPaise;
    const agencyFee = Math.max(0, ct.netPricePaise - adBudget);
    const items: DraftLineItem[] = [
      {
        description: `${ct.packageName} — Agency Service Fee`,
        itemType: 'package_fee',
        quantity: 1,
        unitPriceRupees: String(agencyFee / 100),
      },
    ];
    if (adBudget > 0) {
      items.push({
        description: `${ct.packageName} — Included Monthly Meta Ad Budget`,
        itemType: 'ad_budget_passthrough',
        quantity: 1,
        unitPriceRupees: String(adBudget / 100),
      });
    }
    setLineItems(items);
  }

  async function refreshInvoices() {
    const res = await fetch('/api/invoices');
    if (res.ok) {
      const json = await res.json();
      setInvoices(json.data);
    }
  }

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          contractId: contractId || null,
          issueDate,
          dueDate,
          discountPaise: Math.round(Number(discountRupees || '0') * 100),
          notes: notes || null,
          lineItems: lineItems.map((li) => ({
            description: li.description,
            itemType: li.itemType,
            quantity: li.quantity,
            unitPricePaise: Math.round(Number(li.unitPriceRupees || '0') * 100),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Failed to create invoice');
        return;
      }

      setNotice(
        isOwner
          ? `Invoice ${json.data.invoiceNo} issued.`
          : `Invoice ${json.data.invoiceNo} submitted for Owner approval.`,
      );
      setDiscountRupees('0');
      setNotes('');
      await refreshInvoices();
    } catch {
      setError('Network error while creating invoice');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApproval(invoiceId: string, decision: 'approve' | 'reject') {
    setError(null);
    const res = await fetch(`/api/invoices/${invoiceId}/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json?.error?.message ?? 'Approval failed');
      return;
    }
    await refreshInvoices();
  }

  async function handleCancel(invoiceId: string) {
    const reason = window.prompt('Enter cancellation reason (minimum 3 characters):');
    if (!reason) return;
    setError(null);
    const res = await fetch(`/api/invoices/${invoiceId}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json?.error?.message ?? 'Cancellation failed');
      return;
    }
    await refreshInvoices();
  }

  async function handleToggleAutoReminders(inv: SerializedInvoice) {
    setError(null);
    setNotice(null);
    const nextPaused = !inv.autoRemindersPaused;
    const res = await fetch(`/api/invoices/${inv.id}/reminders`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        autoRemindersPaused: nextPaused,
        remindersPauseReason: nextPaused ? 'Paused by staff' : null,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Unable to update reminder status');
      return;
    }
    setNotice(
      nextPaused
        ? `Auto-reminders paused for ${inv.invoiceNo}.`
        : `Auto-reminders resumed for ${inv.invoiceNo}.`,
    );
    await refreshInvoices();
  }

  async function handleCopyPayLink(inv: SerializedInvoice) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/invoices/${inv.id}/reminders`, { method: 'POST' });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Unable to create pay link');
      return;
    }
    try {
      await navigator.clipboard.writeText(json.data.payUrl);
      setNotice(`1-click Pay Link copied for ${inv.invoiceNo}: ${json.data.payUrl}`);
    } catch {
      setNotice(`1-click Pay Link ready for ${inv.invoiceNo}: ${json.data.payUrl}`);
    }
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

      {pendingInvoices.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5">
          <h2 className="text-base font-bold text-amber-950">
            Invoices Awaiting Owner Approval ({pendingInvoices.length})
          </h2>
          <div className="mt-3 space-y-2.5">
            {pendingInvoices.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 text-sm"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {inv.invoiceNo} — {inv.clientName} ({formatInrFromPaise(inv.totalPaise)})
                  </p>
                  <p className="text-xs text-slate-500">
                    Issue: {inv.issueDate} • Due: {inv.dueDate}
                  </p>
                </div>
                {isOwner ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleApproval(inv.id, 'approve')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve & Issue
                    </button>
                    <button
                      type="button"
                      onClick={() => handleApproval(inv.id, 'reject')}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700"
                    >
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-amber-800">Pending Owner Approval</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-sky-600" />
            <h2 className="text-lg font-bold text-slate-900">Create Non-GST Invoice</h2>
          </div>
          {!isOwner && (
            <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
              Requires Owner Approval Before Issuing
            </span>
          )}
        </div>

        <form onSubmit={handleCreateInvoice} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="inv-client" className="mb-1 block text-xs font-medium text-slate-700">
                Client
              </label>
              <select
                id="inv-client"
                required
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  setContractId('');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select client...</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.businessName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="inv-contract" className="mb-1 block text-xs font-medium text-slate-700">
                Contract (Auto-fills Items)
              </label>
              <select
                id="inv-contract"
                value={contractId}
                onChange={(e) => handleContractSelect(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Custom / Standalone Invoice</option>
                {clientContracts.map((ct) => (
                  <option key={ct.id} value={ct.id}>
                    {ct.packageName} ({formatInrFromPaise(ct.netPricePaise)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="inv-issue" className="mb-1 block text-xs font-medium text-slate-700">
                Issue Date (IST)
              </label>
              <input
                id="inv-issue"
                type="date"
                required
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="inv-due" className="mb-1 block text-xs font-medium text-slate-700">
                Due Date (IST)
              </label>
              <input
                id="inv-due"
                type="date"
                required
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase text-slate-600">
                Line Items (Separate Agency Fee vs Meta Ad Budget vs Extra Setups)
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setLineItems((prev) => [
                      ...prev,
                      {
                        description: 'Additional Meta Ads Setup (INR 1,000/setup)',
                        itemType: 'extra_ad_setup',
                        quantity: 1,
                        unitPriceRupees: '1000',
                      },
                    ])
                  }
                  className="rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800"
                >
                  + Extra Meta Ads Setup (₹1,000)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setLineItems((prev) => [
                      ...prev,
                      { description: '', itemType: 'add_on', quantity: 1, unitPriceRupees: '' },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium"
                >
                  <Plus className="h-3 w-3" /> Add Line Item
                </button>
              </div>
            </div>

            {lineItems.map((li, idx) => (
              <div key={idx} className="grid gap-2 sm:grid-cols-12">
                <input
                  required
                  value={li.description}
                  onChange={(e) => {
                    const copy = [...lineItems];
                    copy[idx] = { ...copy[idx], description: e.target.value };
                    setLineItems(copy);
                  }}
                  placeholder="Description"
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-5"
                />
                <select
                  value={li.itemType}
                  onChange={(e) => {
                    const copy = [...lineItems];
                    copy[idx] = {
                      ...copy[idx],
                      itemType: e.target.value as InvoiceLineItemType,
                    };
                    setLineItems(copy);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs sm:col-span-3"
                >
                  <option value="package_fee">Agency Package Fee</option>
                  <option value="ad_budget_passthrough">Included Ad Budget</option>
                  <option value="extra_ad_setup">Extra Meta Ads Setup</option>
                  <option value="add_on">Add-on Service</option>
                  <option value="reimbursement">Reimbursable Client Cost</option>
                </select>
                <input
                  type="number"
                  min="1"
                  required
                  value={li.quantity}
                  onChange={(e) => {
                    const copy = [...lineItems];
                    copy[idx] = { ...copy[idx], quantity: Math.max(1, Number(e.target.value)) };
                    setLineItems(copy);
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs sm:col-span-1"
                />
                <div className="flex gap-1.5 sm:col-span-3">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    placeholder="Unit INR"
                    value={li.unitPriceRupees}
                    onChange={(e) => {
                      const copy = [...lineItems];
                      copy[idx] = { ...copy[idx], unitPriceRupees: e.target.value };
                      setLineItems(copy);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                  {lineItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setLineItems((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg border border-slate-300 bg-white px-2 text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="inv-disc" className="mb-1 block text-xs font-medium text-slate-700">
                Invoice Discount (INR)
              </label>
              <input
                id="inv-disc"
                type="number"
                min="0"
                step="0.01"
                value={discountRupees}
                onChange={(e) => setDiscountRupees(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="inv-notes" className="mb-1 block text-xs font-medium text-slate-700">
                Notes (Optional)
              </label>
              <input
                id="inv-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Payment instructions or billing period"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !clientId}
            className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {submitting
              ? 'Creating invoice...'
              : isOwner
                ? 'Generate & Issue Invoice'
                : 'Submit Invoice for Owner Approval'}
          </button>
        </form>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h3 className="text-base font-semibold text-slate-900">Invoices ({invoices.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Dates</th>
                <th className="px-4 py-3">Total / Paid</th>
                <th className="px-4 py-3">Outstanding</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoices.map((inv) => (
                <tr key={inv.id}>
                  <td className="px-4 py-3">
                    <p className="font-mono text-xs font-bold text-slate-900">{inv.invoiceNo}</p>
                    <p className="text-xs text-slate-600">{inv.clientName}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>Issue: {inv.issueDate}</div>
                    <div>Due: {inv.dueDate}</div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div data-bmx-keep="true" className="bmx-amt-monthly font-bold">
                      {formatInrFromPaise(inv.totalPaise)}
                    </div>
                    <div data-bmx-keep="true" className="bmx-amt-paid font-semibold">
                      Paid: {formatInrFromPaise(inv.paidPaise)}
                    </div>
                  </td>
                  <td data-bmx-keep="true" className="bmx-amt-unpaid px-4 py-3 font-bold">
                    {formatInrFromPaise(inv.outstandingPaise)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[inv.status]}`}
                    >
                      {inv.status.replaceAll('_', ' ')}
                    </span>
                    {inv.dunningStage && (
                      <p className="mt-1 text-[10px] font-semibold text-slate-500">
                        Dunning: {inv.dunningStage}
                      </p>
                    )}
                    {inv.autoRemindersPaused && (
                      <p className="mt-0.5 text-[10px] font-semibold text-amber-700">
                        Reminders Paused
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-2">
                      <a
                        href={`/api/invoices/${inv.id}/pdf`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Download className="h-3 w-3" /> PDF
                      </a>
                      {(inv.status === 'issued' || inv.status === 'partially_paid') &&
                        inv.outstandingPaise > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleCopyPayLink(inv)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-medium text-sky-800 hover:bg-sky-100"
                            >
                              <Link2 className="h-3 w-3" /> Pay Link
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleAutoReminders(inv)}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                                inv.autoRemindersPaused
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                  : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                              }`}
                            >
                              {inv.autoRemindersPaused ? (
                                <>
                                  <BellRing className="h-3 w-3" /> Resume Alerts
                                </>
                              ) : (
                                <>
                                  <BellOff className="h-3 w-3" /> Pause Alerts
                                </>
                              )}
                            </button>
                          </>
                        )}
                      {isOwner && inv.status !== 'cancelled' && inv.paidPaise === 0 && (
                        <button
                          type="button"
                          onClick={() => handleCancel(inv.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                        >
                          <Ban className="h-3 w-3" /> Cancel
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
