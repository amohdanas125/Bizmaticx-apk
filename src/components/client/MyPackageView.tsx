'use client';

import { useState } from 'react';
import { Calendar, CheckCircle2, Package, Send } from 'lucide-react';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import type {
  ContractRequestStatus,
  ContractRequestType,
  ContractWithDeliverables,
} from '@/modules/clients-packages/types';

interface SerializedContract
  extends Omit<ContractWithDeliverables, 'approvedAt' | 'createdAt' | 'updatedAt'> {
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface SerializedRequest {
  id: string;
  requestType: ContractRequestType;
  details: string;
  status: ContractRequestStatus;
  reviewNotes: string | null;
  createdAt: string;
}

export function MyPackageView({
  businessName,
  activeContract,
  initialRequests,
}: {
  businessName: string;
  activeContract: SerializedContract | null;
  initialRequests: SerializedRequest[];
}) {
  const [requests, setRequests] = useState<SerializedRequest[]>(initialRequests);
  const [requestType, setRequestType] = useState<ContractRequestType>('renewal');
  const [details, setDetails] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!activeContract) return;
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/client/package/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractId: activeContract.id,
          requestType,
          details,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Failed to submit request');
        return;
      }

      setRequests((prev) => [
        {
          id: json.data.id,
          requestType: json.data.requestType,
          details: json.data.details,
          status: json.data.status,
          reviewNotes: json.data.reviewNotes ?? null,
          createdAt: json.data.createdAt,
        },
        ...prev,
      ]);
      setDetails('');
      setSuccess('Your request has been sent to the BizmaticX team.');
    } catch {
      setError('Network error while submitting request');
    } finally {
      setSubmitting(false);
    }
  }

  if (!activeContract) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
        <Package className="mx-auto h-8 w-8 text-slate-400" />
        <h2 className="mt-3 text-base font-semibold text-slate-900">No Active Package Yet</h2>
        <p className="mt-1 text-sm text-slate-500">
          Your BizmaticX agency package has not been activated yet. Please contact your account
          manager.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {businessName}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h2 className="text-xl font-bold text-slate-900">{activeContract.packageName}</h2>
              <span className="rounded-full bg-sky-50 px-3 py-0.5 text-xs font-semibold text-sky-700">
                {activeContract.displayStatus}
              </span>
            </div>
            <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
              <Calendar className="h-3.5 w-3.5 text-slate-400" />
              {activeContract.startDate} to {activeContract.endDate} ({activeContract.durationDays}{' '}
              days)
              {activeContract.renewalDate ? ` • Renewal: ${activeContract.renewalDate}` : ''}
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 px-4 py-3 text-right">
            <p className="text-xs text-slate-500">Agreed Net Package Fee (Non-GST)</p>
            <p data-bmx-keep="true" className="bmx-amt-monthly text-xl font-bold">
              {formatInrFromPaise(activeContract.netPricePaise)}
            </p>
            {activeContract.discountPaise > 0 && (
              <p className="text-[11px] text-emerald-700">
                Includes {formatInrFromPaise(activeContract.discountPaise)} discount from{' '}
                {formatInrFromPaise(activeContract.agreedPricePaise)}
              </p>
            )}
            {activeContract.includedAdBudgetPaise > 0 && (
              <p className="text-[11px] text-sky-700">
                Includes {formatInrFromPaise(activeContract.includedAdBudgetPaise)} monthly Meta Ad
                spend allowance
              </p>
            )}
          </div>
        </div>

        <div className="mt-5 grid gap-4 border-t border-slate-200 pt-4 text-xs sm:grid-cols-3">
          <div>
            <p className="font-semibold text-slate-500">Platforms</p>
            <p className="mt-1 text-slate-800">
              {activeContract.platforms.length > 0 ? activeContract.platforms.join(', ') : '—'}
            </p>
          </div>
          <div>
            <p className="font-semibold text-slate-500">Payment Schedule</p>
            <p className="mt-1 text-slate-800">{activeContract.paymentSchedule || 'As agreed'}</p>
          </div>
          <div>
            <p className="font-semibold text-slate-500">Exclusions</p>
            <p className="mt-1 text-slate-800">{activeContract.exclusions || 'None specified'}</p>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h3 className="text-base font-bold text-slate-900">Deliverables & Usage</h3>
        {activeContract.deliverables.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No itemized deliverables listed.</p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {activeContract.deliverables.map((d) => {
              const pct =
                d.quantity && d.quantity > 0
                  ? Math.min(100, Math.round((d.usageCount / d.quantity) * 100))
                  : null;
              return (
                <div key={d.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-semibold text-slate-900">{d.serviceName}</p>
                    <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      {d.period}
                    </span>
                  </div>
                  {d.quantity === null ? (
                    <p className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Ongoing included service
                    </p>
                  ) : (
                    <div className="mt-2.5 space-y-1.5">
                      <div className="flex justify-between text-xs text-slate-600">
                        <span>Used: {d.usageCount}</span>
                        <span>Remaining: {d.remainingCount} / {d.quantity}</span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                        <div
                          className="h-full rounded-full bg-sky-600"
                          style={{ width: `${pct ?? 0}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="text-base font-bold text-slate-900">
            Request Add-on, Change, or Renewal
          </h3>
          {error && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
          {success && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {success}
            </div>
          )}

          <form onSubmit={handleSubmitRequest} className="mt-4 space-y-4">
            <div>
              <label htmlFor="req-type" className="mb-1 block text-xs font-medium text-slate-700">
                Request Type
              </label>
              <select
                id="req-type"
                value={requestType}
                onChange={(e) => setRequestType(e.target.value as ContractRequestType)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="renewal">Package Renewal</option>
                <option value="upgrade">Upgrade Package</option>
                <option value="add_on">Add-on Service</option>
                <option value="change">Change Request</option>
              </select>
            </div>
            <div>
              <label htmlFor="req-det" className="mb-1 block text-xs font-medium text-slate-700">
                Details
              </label>
              <textarea
                id="req-det"
                rows={3}
                required
                minLength={5}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Tell us what you need..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? 'Sending...' : 'Submit Request'}
            </button>
          </form>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="text-base font-bold text-slate-900">Your Requests ({requests.length})</h3>
          {requests.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">No requests submitted yet.</p>
          ) : (
            <ul className="mt-3 space-y-2.5 text-xs">
              {requests.map((r) => (
                <li key={r.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold uppercase text-slate-800">{r.requestType}</span>
                    <span className="rounded-full bg-white px-2 py-0.5 font-medium text-slate-700">
                      {r.status}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{r.details}</p>
                  {r.reviewNotes && (
                    <p className="mt-1 text-emerald-700">Owner note: {r.reviewNotes}</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
