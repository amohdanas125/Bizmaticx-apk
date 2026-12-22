'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Bell, CheckCheck, CreditCard, Download, Eye, FileCheck2, ShieldCheck, X } from 'lucide-react';
import { launchCashfreeCheckout } from '@/lib/cashfree-browser';
import { consumePaymentVoiceAlertFromUrl, unlockNotificationAudio } from '@/lib/sound-chime';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import type { CashfreeEnvironment, GatewayOrderRecord } from '@/modules/payment-gateway/types';
import type { SerializedInvoice } from '@/components/admin/InvoicesManager';
import type { SerializedPayment } from '@/components/admin/PaymentsManager';

export interface SerializedGatewayOrder
  extends Omit<GatewayOrderRecord, 'paidAt' | 'createdAt' | 'updatedAt'> {
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ClientNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
}

export function MyPaymentsView({
  totalBilledPaise,
  totalPaidPaise,
  outstandingPaise,
  nextDueDate,
  invoices,
  payments,
  initialNotifications,
  initialGatewayOrders = [],
}: {
  totalBilledPaise: number;
  totalPaidPaise: number;
  outstandingPaise: number;
  nextDueDate: string | null;
  invoices: SerializedInvoice[];
  payments: SerializedPayment[];
  initialNotifications: ClientNotification[];
  initialGatewayOrders?: SerializedGatewayOrder[];
}) {
  const router = useRouter();
  const [notes, setNotes] = useState<ClientNotification[]>(initialNotifications);
  const [gatewayOrders, setGatewayOrders] =
    useState<SerializedGatewayOrder[]>(initialGatewayOrders);

  const [payInvoice, setPayInvoice] = useState<SerializedInvoice | null>(null);
  const [payRupees, setPayRupees] = useState('');
  const [activeSandboxSession, setActiveSandboxSession] = useState<{
    order: SerializedGatewayOrder;
    invoiceNo: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [gwError, setGwError] = useState<string | null>(null);
  const [gwSuccess, setGwSuccess] = useState<string | null>(null);

  useEffect(() => {
    unlockNotificationAudio();
    void consumePaymentVoiceAlertFromUrl(outstandingPaise);

    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const cfOrderId = params.get('cf_order_id')?.trim();
    if (!cfOrderId) return;

    params.delete('cf_order_id');
    const cleanSearch = params.toString();
    window.history.replaceState(
      {},
      '',
      `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`,
    );

    void (async () => {
      setBusy(true);
      try {
        const res = await fetch('/api/payments/gateway/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: cfOrderId }),
        });
        const json = await res.json();
        if (res.ok && json.data?.order) {
          const updated = json.data.order as SerializedGatewayOrder;
          setGatewayOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
          setGwSuccess(`Cashfree payment verified for ${updated.invoiceNo}.`);
          router.refresh();
        } else {
          setGwError(json.error?.message || 'Cashfree return verification pending.');
        }
      } finally {
        setBusy(false);
      }
    })();
  }, [outstandingPaise, router]);

  const unreadCount = notes.filter((n) => !n.readAt).length;

  async function markAllRead() {
    const res = await fetch('/api/client/notifications/read', { method: 'POST' });
    if (res.ok) {
      const now = new Date().toISOString();
      setNotes((prev) => prev.map((n) => ({ ...n, readAt: n.readAt ?? now })));
    }
  }

  function openPayModal(inv: SerializedInvoice) {
    setPayInvoice(inv);
    setPayRupees((inv.outstandingPaise / 100).toFixed(2));
    setGwError(null);
    setGwSuccess(null);
  }

  async function handleStartGatewayCheckout(e: React.FormEvent) {
    e.preventDefault();
    if (!payInvoice) return;
    setGwError(null);
    setGwSuccess(null);
    const amountPaise = Math.round(Number(payRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      setGwError('Please enter a valid payment amount.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/payments/gateway/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoiceId: payInvoice.id, amountPaise }),
      });
      const json = await res.json();
      if (!res.ok) {
        setGwError(json.error?.message || 'Unable to initiate online payment');
        return;
      }

      const session = json.data as {
        order: SerializedGatewayOrder;
        checkout: {
          provider: 'cashfree' | 'sandbox';
          environment: CashfreeEnvironment;
          appId: string;
          providerOrderId: string;
          paymentSessionId: string | null;
          amountPaise: number;
          currency: string;
          invoiceNo: string;
          clientName: string;
        };
      };

      setGatewayOrders((prev) => [session.order, ...prev]);

      if (session.checkout.provider === 'sandbox' || !session.checkout.paymentSessionId) {
        setPayInvoice(null);
        setActiveSandboxSession({
          order: session.order,
          invoiceNo: session.checkout.invoiceNo,
        });
        return;
      }

      const outcome = await launchCashfreeCheckout({
        paymentSessionId: session.checkout.paymentSessionId,
        environment: session.checkout.environment,
        redirectTarget: '_modal',
      });
      if (outcome.errorMessage) {
        setGwError(outcome.errorMessage);
        return;
      }
      if (outcome.redirected) {
        return;
      }

      const verifyRes = await fetch('/api/payments/gateway/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ orderId: session.checkout.providerOrderId }),
      });
      if (verifyRes.ok) {
        const verifyJson = await verifyRes.json();
        const updated = verifyJson.data?.order as SerializedGatewayOrder | undefined;
        if (updated) {
          setGatewayOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
        }
        setPayInvoice(null);
        setGwSuccess(`Cashfree online payment verified for ${session.checkout.invoiceNo}.`);
        router.refresh();
      } else {
        const vJson = await verifyRes.json();
        setGwError(vJson.error?.message || 'Payment verification failed');
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSandboxAction(simulateFailure: boolean) {
    if (!activeSandboxSession) return;
    setBusy(true);
    setGwError(null);
    try {
      const res = await fetch('/api/payments/gateway/sandbox-complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId: activeSandboxSession.order.providerOrderId,
          simulateFailure,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setGwError(json.error?.message || 'Gateway settlement failed');
        return;
      }
      const updated = json.data.order as SerializedGatewayOrder;
      setGatewayOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setActiveSandboxSession(null);
      if (simulateFailure) {
        setGwError(`Test payment marked failed for ${updated.invoiceNo}.`);
      } else {
        setGwSuccess(
          `Online payment captured for ${updated.invoiceNo} (${updated.providerPaymentId}).`,
        );
        router.refresh();
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {gwError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {gwError}
        </div>
      )}
      {gwSuccess && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {gwSuccess}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Total Billed (Non-GST)</p>
          <p data-bmx-keep="true" className="bmx-amt-monthly mt-1 text-xl font-bold">
            {formatInrFromPaise(totalBilledPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Total Paid</p>
          <p data-bmx-keep="true" className="bmx-amt-paid mt-1 text-xl font-bold">
            {formatInrFromPaise(totalPaidPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Unpaid / Outstanding</p>
          <p data-bmx-keep="true" className="bmx-amt-unpaid mt-1 text-xl font-bold">
            {formatInrFromPaise(outstandingPaise)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Next Due Date</p>
          <p className="mt-1 text-xl font-bold text-slate-900">{nextDueDate || 'No dues'}</p>
        </div>
      </div>

      {invoices.some((inv) => inv.paidPaise > 0) && (
        <section className="bmx-card p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="bmx-neu-sm flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--bmx-accent-ink)]">
                <FileCheck2 className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-base font-extrabold text-[var(--bmx-ink)]">
                  Paid Bills &amp; Official PDF Archive
                </h2>
                <p className="text-xs text-[var(--bmx-ink-muted)]">
                  Download branded BizmaticX PDF bills anytime with watermark &amp; applied payment trail
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {invoices
              .filter((inv) => inv.paidPaise > 0)
              .map((inv) => {
                const isSettled = inv.status === 'paid' || inv.outstandingPaise <= 0;
                return (
                  <div
                    key={inv.id}
                    className="bmx-neu-inset flex flex-col justify-between gap-3 rounded-2xl p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs font-extrabold text-[var(--bmx-ink)]">
                          {inv.invoiceNo}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--bmx-ink-muted)]">
                          Issued {inv.issueDate}
                        </p>
                      </div>
                      <span
                        style={{
                          backgroundColor: isSettled
                            ? 'var(--bmx-success-bg)'
                            : 'var(--bmx-warn-bg)',
                          color: isSettled ? 'var(--bmx-success-ink)' : 'var(--bmx-warn-ink)',
                        }}
                        className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
                      >
                        {isSettled ? 'Paid in Full' : 'Partial Paid'}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[11px] text-[var(--bmx-ink-muted)]">Paid Amount</span>
                      <span data-bmx-keep="true" className="bmx-amt-paid tabular-nums text-sm font-extrabold">
                        {formatInrFromPaise(inv.paidPaise)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <a
                        href={`/api/invoices/${inv.id}/pdf?preview=1`}
                        target="_blank"
                        rel="noreferrer"
                        className="bmx-neu-pill inline-flex flex-1 items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold transition hover:opacity-90"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
                      </a>
                      <a
                        href={`/api/invoices/${inv.id}/pdf`}
                        style={{
                          background:
                            'linear-gradient(90deg, var(--bmx-accent), var(--bmx-accent-secondary))',
                          color: 'var(--bmx-on-accent)',
                        }}
                        className="inline-flex flex-2 items-center justify-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold shadow-xs transition hover:opacity-95"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span data-bmx-keep="true">Paid Bill PDF</span>
                      </a>
                    </div>
                  </div>
                );
              })}
          </div>
        </section>
      )}

      {payInvoice && (
        <form
          onSubmit={handleStartGatewayCheckout}
          className="bmx-card space-y-3 border border-[var(--bmx-border-light)] bg-[var(--bmx-surface-alt)] p-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[var(--bmx-ink)]">
              Pay Invoice {payInvoice.invoiceNo} Online
            </h2>
            <button
              type="button"
              onClick={() => setPayInvoice(null)}
              aria-label="Close pay modal"
              className="text-[var(--bmx-ink-muted)] hover:text-[var(--bmx-ink)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="text-xs text-[var(--bmx-ink-muted)]">
            Remaining balance: {formatInrFromPaise(payInvoice.outstandingPaise)}
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="gw-amount" className="mb-1 block text-xs font-medium text-[var(--bmx-ink)]">
                Amount to Pay (INR)
              </label>
              <input
                id="gw-amount"
                type="number"
                min="1"
                step="0.01"
                max={(payInvoice.outstandingPaise / 100).toFixed(2)}
                required
                value={payRupees}
                onChange={(e) => setPayRupees(e.target.value)}
                className="bmx-neu-inset rounded-lg border px-3 py-2 text-sm text-[var(--bmx-ink)]"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <CreditCard className="h-4 w-4" />
              {busy ? 'Creating Order...' : 'Proceed to Pay'}
            </button>
          </div>
        </form>
      )}

      {activeSandboxSession && (
        <div
          role="dialog"
          aria-label="Gateway sandbox checkout"
          className="space-y-4 rounded-2xl border border-emerald-300 bg-white p-5 shadow-md"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900">
                Secure Test Gateway Checkout ({activeSandboxSession.invoiceNo})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveSandboxSession(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="text-xs text-slate-700">
            <p>
              Order Reference:{' '}
              <span className="font-mono font-semibold">
                {activeSandboxSession.order.providerOrderId}
              </span>
            </p>
            <p className="mt-1 text-base font-bold text-slate-900">
              {formatInrFromPaise(activeSandboxSession.order.amountPaise)}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSandboxAction(false)}
              className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {busy ? 'Verifying...' : 'Complete Test Payment'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSandboxAction(true)}
              className="rounded-lg border border-rose-300 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              Simulate Failure
            </button>
          </div>
        </div>
      )}

      {notes.length > 0 && (
        <div className="bmx-card p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[var(--bmx-accent-ink)]" />
              <h2 className="text-sm font-bold text-[var(--bmx-ink)]">
                Billing Notifications ({unreadCount} unread)
              </h2>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="bmx-neu-pill inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition hover:opacity-90"
              >
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            )}
          </div>
          <ul className="mt-3 space-y-2 text-xs">
            {notes.slice(0, 5).map((n) => (
              <li
                key={n.id}
                className={`rounded-xl border px-3.5 py-2.5 transition ${
                  n.readAt
                    ? 'border-[var(--bmx-border-subtle)] bg-[var(--bmx-surface-inset)]'
                    : 'border-[var(--bmx-accent-ink)]/30 bg-[var(--bmx-accent-soft)]'
                }`}
              >
                <p className="font-semibold text-[var(--bmx-ink)]">{n.title}</p>
                <p className="mt-0.5 text-[var(--bmx-ink-muted)]">{n.body}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-bold text-slate-900">Invoices ({invoices.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Issue / Due</th>
                <th className="px-4 py-3">Total</th>
                <th className="px-4 py-3">Outstanding</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-xs text-slate-500">
                    No invoices issued yet.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const payable =
                    (inv.status === 'issued' || inv.status === 'partially_paid') &&
                    inv.outstandingPaise > 0;
                  return (
                    <tr key={inv.id}>
                      <td className="px-4 py-3 font-mono text-xs font-bold text-slate-900">
                        {inv.invoiceNo}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {inv.issueDate} • Due {inv.dueDate}
                      </td>
                      <td data-bmx-keep="true" className="bmx-amt-monthly px-4 py-3 text-xs font-bold">
                        {formatInrFromPaise(inv.totalPaise)}
                      </td>
                      <td data-bmx-keep="true" className="bmx-amt-unpaid px-4 py-3 text-xs font-bold">
                        {formatInrFromPaise(inv.outstandingPaise)}
                      </td>
                      <td className="px-4 py-3 text-xs capitalize text-slate-700">
                        {inv.status.replaceAll('_', ' ')}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap justify-end gap-2">
                          {payable && (
                            <button
                              type="button"
                              onClick={() => openPayModal(inv)}
                              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-sky-700"
                            >
                              <CreditCard className="h-3 w-3" /> Pay Online
                            </button>
                          )}
                          <a
                            href={`/api/invoices/${inv.id}/pdf?preview=1`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Eye className="h-3 w-3" /> Preview
                          </a>
                          <a
                            href={`/api/invoices/${inv.id}/pdf`}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Download className="h-3 w-3" />{' '}
                            {inv.status === 'paid' || (inv.paidPaise > 0 && inv.outstandingPaise === 0)
                              ? 'Paid Bill PDF'
                              : 'Invoice PDF'}
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {gatewayOrders.length > 0 && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-6 py-4">
            <h2 className="text-base font-bold text-slate-900">
              Online Checkout History ({gatewayOrders.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Order ID</th>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {gatewayOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="px-4 py-3 font-mono text-slate-800">{o.providerOrderId}</td>
                    <td className="px-4 py-3 font-mono text-slate-700">{o.invoiceNo}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      {formatInrFromPaise(o.amountPaise)}
                    </td>
                    <td className="px-4 py-3 capitalize font-semibold text-slate-700">
                      {o.status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Payment Ledger ({payments.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Mode / UTR</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-xs text-slate-500">
                    No payments recorded yet.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 text-xs text-slate-700">{p.paidAt}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {p.invoiceNo || 'Advance'}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-semibold uppercase">{p.mode}</span>{' '}
                      {p.reference ? <span className="font-mono text-slate-500">({p.reference})</span> : null}
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-emerald-700">
                      {formatInrFromPaise(p.amountPaise)}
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
                          href={`/api/payments/${p.id}/receipt?preview=1`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="h-3 w-3" /> Preview
                        </a>
                        <a
                          href={`/api/payments/${p.id}/receipt`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Download className="h-3 w-3" /> Receipt PDF
                        </a>
                      </div>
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
