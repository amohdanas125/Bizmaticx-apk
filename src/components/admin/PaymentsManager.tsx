'use client';

import { useState } from 'react';
import { Check, CreditCard, Download, Eye, FileUp, X } from 'lucide-react';
import { formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import {
  PAYMENT_MODES,
  type AgingReport,
  type InvoiceProofSubmissionRecord,
  type PaymentMode,
  type PaymentRecord,
} from '@/modules/billing-payments/types';
import type { Role } from '@/modules/identity-access/types';
import type { SerializedGatewayOrder } from '@/components/client/MyPaymentsView';

export interface SerializedPayment extends Omit<PaymentRecord, 'createdAt'> {
  createdAt: string;
}

export interface SerializedProofSubmission
  extends Omit<InvoiceProofSubmissionRecord, 'reviewedAt' | 'createdAt'> {
  reviewedAt: string | null;
  createdAt: string;
}

interface ClientOption {
  id: string;
  businessName: string;
}

interface OpenInvoiceOption {
  id: string;
  clientId: string;
  invoiceNo: string;
  outstandingPaise: number;
}

export function PaymentsManager({
  initialPayments,
  initialAging,
  clients,
  openInvoices,
  initialGatewayOrders = [],
  initialProofSubmissions = [],
}: {
  initialPayments: SerializedPayment[];
  initialAging: AgingReport;
  clients: ClientOption[];
  openInvoices: OpenInvoiceOption[];
  currentUserRole?: Role;
  initialGatewayOrders?: SerializedGatewayOrder[];
  initialProofSubmissions?: SerializedProofSubmission[];
}) {
  const [paymentsList, setPaymentsList] = useState<SerializedPayment[]>(initialPayments);
  const [gatewayOrders, setGatewayOrders] =
    useState<SerializedGatewayOrder[]>(initialGatewayOrders);
  const [proofSubmissions, setProofSubmissions] =
    useState<SerializedProofSubmission[]>(initialProofSubmissions);
  const [aging, setAging] = useState<AgingReport>(initialAging);
  const [gwInvoiceId, setGwInvoiceId] = useState(openInvoices[0]?.id ?? '');

  const [clientId, setClientId] = useState(clients[0]?.id ?? '');
  const [invoiceId, setInvoiceId] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [paidAt, setPaidAt] = useState(getIstTodayIso());
  const [mode, setMode] = useState<PaymentMode>('upi');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const clientOpenInvoices = openInvoices.filter((i) => i.clientId === clientId);

  async function handleCreateGatewayOrder(e: React.FormEvent) {
    e.preventDefault();
    if (!gwInvoiceId) return;
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/payments/gateway/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId: gwInvoiceId }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error?.message || 'Failed to create online payment order');
        return;
      }
      setGatewayOrders((prev) => [json.data.order, ...prev]);
      setNotice(
        `Online gateway order ${json.data.order.providerOrderId} generated for ${json.data.order.invoiceNo}. Client can complete payment in My Payments.`,
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function refreshAll() {
    const [payRes, agingRes, proofRes] = await Promise.all([
      fetch('/api/payments'),
      fetch('/api/reports/aging'),
      fetch('/api/payments/proofs'),
    ]);
    if (payRes.ok) setPaymentsList((await payRes.json()).data);
    if (agingRes.ok) setAging((await agingRes.json()).data);
    if (proofRes.ok) setProofSubmissions((await proofRes.json()).data);
  }

  async function handleReviewProof(id: string, decision: 'approve' | 'reject') {
    setError(null);
    setNotice(null);
    const reason =
      decision === 'reject'
        ? window.prompt('Rejection reason (optional):') ?? 'Unable to verify reference'
        : null;
    const res = await fetch(`/api/payments/proofs/${id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, reason }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to review proof submission');
      return;
    }
    setNotice(
      decision === 'approve'
        ? 'Client UTR proof approved, payment recorded, and receipt confirmation sent!'
        : 'Client proof rejected and client notified.',
    );
    await refreshAll();
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      let proofMeta: {
        proofStorageKey?: string;
        proofFilename?: string;
        proofMimeType?: string;
      } = {};

      if (proofFile) {
        const fd = new FormData();
        fd.append('clientId', clientId);
        fd.append('file', proofFile);
        const upRes = await fetch('/api/payments/proof-upload', {
          method: 'POST',
          body: fd,
        });
        const upJson = await upRes.json();
        if (!upRes.ok) {
          setError(upJson?.error?.message ?? 'Proof upload failed');
          return;
        }
        proofMeta = {
          proofStorageKey: upJson.data.proofStorageKey,
          proofFilename: upJson.data.proofFilename,
          proofMimeType: upJson.data.proofMimeType,
        };
      }

      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          invoiceId: invoiceId || null,
          amountPaise: Math.round(Number(amountRupees || '0') * 100),
          paidAt,
          mode,
          reference: reference || null,
          notes: notes || null,
          ...proofMeta,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Failed to record payment');
        return;
      }

      setAmountRupees('');
      setReference('');
      setNotes('');
      setProofFile(null);
      setNotice('Payment recorded and client notification sent.');
      await refreshAll();
    } catch {
      setError('Network error while recording payment');
    } finally {
      setSubmitting(false);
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

      {proofSubmissions.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-6 shadow-sm">
          <h2 className="text-base font-bold text-amber-950">
            Client UTR Proof Submissions (
            {proofSubmissions.filter((p) => p.status === 'pending_review').length} pending)
          </h2>
          <div className="mt-3 space-y-2.5">
            {proofSubmissions.map((pr) => (
              <div
                key={pr.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-white p-3.5 text-xs"
              >
                <div>
                  <p className="font-bold text-slate-900">
                    {pr.clientName} • <span className="font-mono">{pr.invoiceNo}</span> •{' '}
                    {formatInrFromPaise(pr.amountPaise)}
                  </p>
                  <p className="mt-0.5 text-slate-600">
                    {pr.mode.toUpperCase()} Ref: <span className="font-mono font-semibold">{pr.reference}</span> • Date: {pr.paidAt}
                    {pr.notes ? ` • "${pr.notes}"` : ''}
                  </p>
                </div>
                {pr.status === 'pending_review' ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => void handleReviewProof(pr.id, 'approve')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-700"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve & Record
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReviewProof(pr.id, 'reject')}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-semibold text-rose-700 hover:bg-rose-50"
                    >
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                ) : (
                  <span
                    className={`rounded-full px-2.5 py-0.5 font-semibold uppercase ${
                      pr.status === 'approved'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {pr.status}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2">
          <CreditCard className="h-5 w-5 text-sky-600" />
          <h2 className="text-lg font-bold text-slate-900">Record Manual Payment & Proof</h2>
        </div>

        <form onSubmit={handleRecordPayment} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="pay-client" className="mb-1 block text-xs font-medium text-slate-700">
              Client
            </label>
            <select
              id="pay-client"
              required
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value);
                setInvoiceId('');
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
            <label htmlFor="pay-inv" className="mb-1 block text-xs font-medium text-slate-700">
              Allocate to Invoice (Optional)
            </label>
            <select
              id="pay-inv"
              value={invoiceId}
              onChange={(e) => setInvoiceId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Unallocated Advance</option>
              {clientOpenInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNo} (Due: {formatInrFromPaise(inv.outstandingPaise)})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="pay-amt" className="mb-1 block text-xs font-medium text-slate-700">
              Amount Received (INR)
            </label>
            <input
              id="pay-amt"
              type="number"
              min="1"
              step="0.01"
              required
              value={amountRupees}
              onChange={(e) => setAmountRupees(e.target.value)}
              placeholder="15000"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="pay-date" className="mb-1 block text-xs font-medium text-slate-700">
              Payment Date
            </label>
            <input
              id="pay-date"
              type="date"
              required
              value={paidAt}
              onChange={(e) => setPaidAt(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="pay-mode" className="mb-1 block text-xs font-medium text-slate-700">
              Payment Mode
            </label>
            <select
              id="pay-mode"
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
            <label htmlFor="pay-ref" className="mb-1 block text-xs font-medium text-slate-700">
              Reference / UTR (Prevents Duplicates)
            </label>
            <input
              id="pay-ref"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. UPI4455667788"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2">
            <label htmlFor="pay-proof" className="mb-1 block text-xs font-medium text-slate-700">
              Payment Proof (JPEG / PNG / WebP / PDF, max 10 MB)
            </label>
            <div className="flex items-center gap-2">
              <FileUp className="h-4 w-4 text-slate-400" />
              <input
                id="pay-proof"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-slate-700"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pay-notes" className="mb-1 block text-xs font-medium text-slate-700">
              Notes (Optional)
            </label>
            <input
              id="pay-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={submitting || !clientId}
              className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting ? 'Recording...' : 'Record Payment'}
            </button>
          </div>
        </form>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-bold text-slate-900">
            Receivables Aging Report (as of {aging.asOfIstDate} IST)
          </h2>
          <p className="text-sm font-bold text-slate-900">
            Total Unpaid:{' '}
            <span data-bmx-keep="true" className="bmx-amt-unpaid font-extrabold">
              {formatInrFromPaise(aging.totalOutstandingPaise)}
            </span>
          </p>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {aging.buckets.map((b) => (
            <div key={b.bucket} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-xs font-medium text-slate-500">{b.label}</p>
              <p data-bmx-keep="true" className="bmx-amt-unpaid mt-1 text-lg font-bold">
                {formatInrFromPaise(b.outstandingPaise)}
              </p>
              <p className="text-xs text-slate-500">{b.invoiceCount} open invoices</p>
            </div>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h3 className="text-base font-semibold text-slate-900">
            Payment Ledger ({paymentsList.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date / Client</th>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Mode / UTR</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3 text-right">Proof & Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {paymentsList.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3 text-xs">
                    <div className="font-semibold text-slate-900">{p.clientName}</div>
                    <div className="text-slate-500">{p.paidAt}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">
                    {p.invoiceNo || 'Advance'}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className="font-semibold uppercase text-slate-800">{p.mode}</span>
                    {p.reference && <div className="font-mono text-slate-500">{p.reference}</div>}
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    <span data-bmx-keep="true" className="bmx-amt-paid font-bold">
                      {formatInrFromPaise(p.amountPaise)}
                    </span>{' '}
                    <span className="ml-1 text-xs font-normal text-slate-500">({p.status})</span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex gap-2">
                      {p.proofStorageKey && (
                        <a
                          href={`/api/payments/${p.id}/proof`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="h-3 w-3" /> Proof
                        </a>
                      )}
                      <a
                        href={`/api/payments/${p.id}/receipt`}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Download className="h-3 w-3" /> Receipt
                      </a>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Online Payment Gateway Orders ({gatewayOrders.length})
            </h2>
            <p className="text-xs text-slate-500">
              Cashfree / Sandbox checkout orders with HMAC webhook verification & duplicate guard
            </p>
          </div>
          {openInvoices.length > 0 && (
            <form onSubmit={handleCreateGatewayOrder} className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Gateway order invoice"
                value={gwInvoiceId}
                onChange={(e) => setGwInvoiceId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                {openInvoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoiceNo} ({formatInrFromPaise(i.outstandingPaise)})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                Create Payment Order
              </button>
            </form>
          )}
        </div>
        {gatewayOrders.length === 0 ? (
          <p className="text-xs text-slate-500">No online gateway orders initiated yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Order ID</th>
                  <th className="px-4 py-2.5">Client / Invoice</th>
                  <th className="px-4 py-2.5">Provider</th>
                  <th className="px-4 py-2.5">Amount</th>
                  <th className="px-4 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {gatewayOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-800">{o.providerOrderId}</td>
                    <td className="px-4 py-2.5">
                      {o.clientName} • <span className="font-mono">{o.invoiceNo}</span>
                    </td>
                    <td className="px-4 py-2.5 uppercase text-slate-600">{o.provider}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">
                      {formatInrFromPaise(o.amountPaise)}
                    </td>
                    <td className="px-4 py-2.5 capitalize font-semibold text-slate-700">
                      {o.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
