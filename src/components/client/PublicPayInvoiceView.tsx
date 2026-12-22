'use client';

import Link from 'next/link';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Eye,
  FileUp,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { launchCashfreeCheckout } from '@/lib/cashfree-browser';
import { consumePaymentVoiceAlertFromUrl, unlockNotificationAudio } from '@/lib/sound-chime';
import { formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import type { PublicInvoicePreview } from '@/modules/billing-payments/pay-links';
import type { CashfreeEnvironment } from '@/modules/payment-gateway/types';

export function PublicPayInvoiceView({
  token,
  initialPreview,
}: {
  token: string;
  initialPreview: PublicInvoicePreview;
}) {
  const [preview, setPreview] = useState<PublicInvoicePreview>(initialPreview);
  const [tab, setTab] = useState<'online' | 'proof'>('online');
  const [amountRupees, setAmountRupees] = useState((initialPreview.outstandingPaise / 100).toFixed(2));

  const [sandboxOrder, setSandboxOrder] = useState<{
    providerOrderId: string;
    amountPaise: number;
  } | null>(null);

  const [proofMode, setProofMode] = useState<'upi' | 'bank_transfer'>('upi');
  const [proofRef, setProofRef] = useState('');
  const [proofDate, setProofDate] = useState(getIstTodayIso());
  const [proofNotes, setProofNotes] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isOpen = preview.status === 'issued' || preview.status === 'partially_paid';

  useEffect(() => {
    unlockNotificationAudio();
    void consumePaymentVoiceAlertFromUrl(isOpen ? preview.outstandingPaise : 0);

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
        const res = await fetch(`/api/pay/${encodeURIComponent(token)}/checkout`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'verify_payment', orderId: cfOrderId }),
        });
        const json = await res.json();
        if (res.ok) {
          setSuccessMsg('Cashfree payment confirmed! Automated reminders for this invoice have stopped.');
          await refreshPreview();
        } else {
          setErrorMsg(json.error?.message || 'Cashfree return verification pending.');
        }
      } finally {
        setBusy(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, preview.outstandingPaise, token]);

  async function refreshPreview() {
    const res = await fetch(`/api/pay/${encodeURIComponent(token)}`);
    const json = await res.json();
    if (res.ok && json.data) {
      setPreview(json.data);
      setAmountRupees((json.data.outstandingPaise / 100).toFixed(2));
    }
  }

  async function handleStartOnlinePayment(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      setErrorMsg('Please enter a valid payment amount.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch(`/api/pay/${encodeURIComponent(token)}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create_order', amountPaise }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to start online payment.');
        return;
      }

      const session = json.data as {
        provider: 'cashfree' | 'sandbox';
        environment: CashfreeEnvironment;
        appId: string;
        providerOrderId: string;
        paymentSessionId: string | null;
        amountPaise: number;
        currency: string;
        invoiceNo: string;
        businessName: string;
        contactName: string;
        email: string | null;
        phone: string;
      };

      if (session.provider === 'sandbox' || !session.paymentSessionId) {
        setSandboxOrder({
          providerOrderId: session.providerOrderId,
          amountPaise: session.amountPaise,
        });
        return;
      }

      const outcome = await launchCashfreeCheckout({
        paymentSessionId: session.paymentSessionId,
        environment: session.environment,
        redirectTarget: '_modal',
      });
      if (outcome.errorMessage) {
        setErrorMsg(outcome.errorMessage);
        return;
      }
      if (outcome.redirected) {
        return;
      }

      const verifyRes = await fetch(`/api/pay/${encodeURIComponent(token)}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_payment',
          orderId: session.providerOrderId,
        }),
      });
      const verifyJson = await verifyRes.json();
      if (!verifyRes.ok) {
        setErrorMsg(verifyJson.error?.message || 'Cashfree payment verification failed.');
        return;
      }
      setSuccessMsg('Cashfree payment confirmed! Automated reminders for this invoice have stopped.');
      await refreshPreview();
    } finally {
      setBusy(false);
    }
  }

  async function handleCompleteSandbox() {
    if (!sandboxOrder) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/pay/${encodeURIComponent(token)}/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sandbox_complete',
          orderId: sandboxOrder.providerOrderId,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Sandbox payment failed.');
        return;
      }
      setSandboxOrder(null);
      setSuccessMsg('Payment confirmed! Automated reminders for this invoice have stopped.');
      await refreshPreview();
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitProof(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const amountPaise = Math.round(Number(amountRupees) * 100);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      setErrorMsg('Please enter a valid transfer amount.');
      return;
    }

    setBusy(true);
    try {
      let proofMeta: {
        proofStorageKey?: string;
        proofFilename?: string;
        proofMimeType?: string;
      } = {};

      if (proofFile) {
        const fd = new FormData();
        fd.append('file', proofFile);
        const upRes = await fetch(`/api/pay/${encodeURIComponent(token)}/proof-upload`, {
          method: 'POST',
          body: fd,
        });
        const upJson = await upRes.json();
        if (!upRes.ok) {
          setErrorMsg(upJson.error?.message || 'Failed to upload screenshot.');
          return;
        }
        proofMeta = upJson.data;
      }

      const res = await fetch(`/api/pay/${encodeURIComponent(token)}/proof`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountPaise,
          mode: proofMode,
          reference: proofRef,
          paidAt: proofDate,
          notes: proofNotes || null,
          ...proofMeta,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to submit payment proof.');
        return;
      }

      setProofRef('');
      setProofNotes('');
      setProofFile(null);
      setSuccessMsg(
        'UTR reference submitted! Automated reminders for this invoice are now paused while our billing team confirms receipt.',
      );
      await refreshPreview();
    } finally {
      setBusy(false);
    }
  }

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

      <div className="bmx-glass overflow-hidden">
        <div className="bmx-hero-indigo flex flex-wrap items-center justify-between gap-4 px-6 py-6 text-white">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-emerald-300">
              BizmaticX Official Invoice
            </p>
            <h1 className="font-mono mt-1 text-xl font-bold tracking-tight">{preview.invoiceNo}</h1>
            <p className="mt-0.5 text-xs text-indigo-100/80">
              Billed to <span className="font-semibold text-white">{preview.businessName}</span> ({preview.contactName})
            </p>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/[0.08] px-4 py-3 text-right backdrop-blur-md">
            <p className="text-[11px] font-medium text-indigo-100/80">Balance Due</p>
            <p className="tabular-nums mt-0.5 text-2xl font-extrabold text-white">
              {formatInrFromPaise(preview.outstandingPaise)}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-300">Due Date: {preview.dueDate}</p>
          </div>
        </div>

        <div className="p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`rounded-full px-3 py-1 font-semibold uppercase ${
                  preview.status === 'paid'
                    ? 'bg-emerald-100 text-emerald-800'
                    : preview.status === 'cancelled' || preview.status === 'refunded'
                      ? 'bg-slate-200 text-slate-700'
                      : 'bg-amber-100 text-amber-800'
                }`}
              >
                {preview.status.replaceAll('_', ' ')}
              </span>
              {preview.pendingProofCount > 0 && isOpen && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-3 py-1 font-semibold text-sky-800">
                  <Clock className="h-3.5 w-3.5" /> UTR Verification Pending (Reminders Paused)
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/api/pay/${encodeURIComponent(token)}/pdf?preview=1`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Eye className="h-3.5 w-3.5" /> Preview PDF
              </a>
              <a
                href={`/api/pay/${encodeURIComponent(token)}/pdf`}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />{' '}
                {preview.status === 'paid' ||
                (preview.paidPaise > 0 && preview.outstandingPaise <= 0)
                  ? 'Download Paid Bill PDF'
                  : 'Download Non-GST PDF'}
              </a>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Item / Service</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Qty</th>
                  <th className="px-4 py-2.5 text-right font-semibold">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {preview.lineItems.map((li) => (
                  <tr key={li.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{li.description}</td>
                    <td className="px-4 py-2.5 text-right text-slate-600">{li.quantity}</td>
                    <td className="px-4 py-2.5 text-right font-semibold text-slate-900">
                      {formatInrFromPaise(li.amountPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 grid gap-2 rounded-xl bg-slate-50 p-4 text-xs text-slate-700 sm:grid-cols-3">
            <div>
              Total Billed:{' '}
              <span className="font-semibold text-slate-900">
                {formatInrFromPaise(preview.totalPaise)}
              </span>
            </div>
            <div>
              Paid + Credited:{' '}
              <span className="font-semibold text-emerald-700">
                {formatInrFromPaise(preview.paidPaise + preview.creditedPaise)}
              </span>
            </div>
            <div>
              Remaining Balance:{' '}
              <span className="font-bold text-slate-900">
                {formatInrFromPaise(preview.outstandingPaise)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {preview.status === 'paid' ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <h2 className="mt-3 text-base font-bold text-emerald-900">Invoice Paid in Full</h2>
          <p className="mt-1 text-xs text-emerald-800">
            Thank you for settling {preview.invoiceNo}. All automatic payment reminders for this
            invoice have been stopped.
          </p>
        </div>
      ) : !isOpen ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">
          This invoice is marked <span className="font-semibold">{preview.status}</span> and does
          not require payment.
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <div className="bmx-tabs-strip mb-5 border-b border-slate-100 pb-4">
            <button
              type="button"
              onClick={() => setTab('online')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'online' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" /> Pay Online (Cashfree / UPI)
            </button>
            <button
              type="button"
              onClick={() => setTab('proof')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
                tab === 'proof' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'
              }`}
            >
              <FileUp className="h-3.5 w-3.5" /> Already Paid? Submit UTR Proof
            </button>
          </div>

          {sandboxOrder && (
            <div className="mb-5 rounded-xl border border-sky-200 bg-sky-50 p-4">
              <p className="text-xs font-bold text-sky-900">
                Sandbox Test Mode Order: {sandboxOrder.providerOrderId}
              </p>
              <p className="mt-1 text-xs text-sky-800">
                Amount: {formatInrFromPaise(sandboxOrder.amountPaise)}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleCompleteSandbox()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Simulate Paid
                </button>
                <button
                  type="button"
                  onClick={() => setSandboxOrder(null)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {tab === 'online' ? (
            <form onSubmit={handleStartOnlinePayment} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Amount to Pay (INR)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-semibold"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1e1b4b] via-[#4338ca] to-[#059669] px-5 py-3.5 text-sm font-semibold text-white shadow-md shadow-indigo-950/20 transition hover:brightness-110 disabled:opacity-50"
              >
                <Lock className="h-4 w-4" />
                {busy
                  ? 'Initiating Checkout...'
                  : `Pay ${formatInrFromPaise(Math.round(Number(amountRupees || 0) * 100))} Now`}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSubmitProof} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Amount Transferred (INR)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    required
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Payment Mode</label>
                  <select
                    value={proofMode}
                    onChange={(e) => setProofMode(e.target.value as 'upi' | 'bank_transfer')}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  >
                    <option value="upi">UPI (GPay / PhonePe / Paytm)</option>
                    <option value="bank_transfer">Bank Transfer (NEFT / IMPS / RTGS)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    UTR / Transaction Reference *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={4}
                    value={proofRef}
                    onChange={(e) => setProofRef(e.target.value)}
                    placeholder="e.g. 432819901234"
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700">
                    Payment Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={proofDate}
                    onChange={(e) => setProofDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Payment Screenshot / PDF Receipt (optional)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                  className="mt-1 block w-full text-xs text-slate-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Notes (optional)</label>
                <input
                  type="text"
                  value={proofNotes}
                  onChange={(e) => setProofNotes(e.target.value)}
                  placeholder="Any additional reference or remarks"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {busy ? 'Submitting Proof...' : 'Submit UTR Proof & Pause Reminders'}
              </button>
            </form>
          )}
        </div>
      )}

      <footer className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-2 text-[11px] text-slate-500">
        <Link href="/policies#services" className="hover:underline">
          Services &amp; INR Pricing
        </Link>
        <span>•</span>
        <Link href="/policies#terms" className="hover:underline">
          Terms
        </Link>
        <span>•</span>
        <Link href="/policies#privacy" className="hover:underline">
          Privacy
        </Link>
        <span>•</span>
        <Link href="/policies#refund" className="hover:underline">
          Refund Policy
        </Link>
        <span>•</span>
        <Link href="/policies#contact" className="hover:underline">
          Contact Us
        </Link>
      </footer>
    </div>
  );
}
