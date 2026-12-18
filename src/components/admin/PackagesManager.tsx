'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Check, MessageSquarePlus, Package, Plus, Power, X } from 'lucide-react';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import type {
  ContractRequestStatus,
  ContractWithDeliverables,
  DeliverablePeriod,
  PackageDeliverableTemplate,
} from '@/modules/clients-packages/types';
import type { Role } from '@/modules/identity-access/types';

export interface SerializedPackageTemplate {
  id: string;
  name: string;
  description: string | null;
  durationDays: number;
  templatePricePaise: number;
  adManagementFeePaise: number;
  includedAdBudgetPaise: number;
  platformsJson: string[];
  defaultDeliverablesJson: PackageDeliverableTemplate[];
  exclusions: string | null;
  paymentSchedule: string | null;
  version: number;
  active: boolean;
}

export interface SerializedPendingContract
  extends Omit<ContractWithDeliverables, 'approvedAt' | 'createdAt' | 'updatedAt'> {
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedContractRequestItem {
  id: string;
  clientId: string;
  clientName: string;
  contractId: string;
  packageName: string;
  requestType: string;
  details: string;
  status: ContractRequestStatus;
  reviewNotes: string | null;
  createdAt: string;
}

export function PackagesManager({
  initialPackages,
  initialPendingContracts,
  initialRequests,
  currentUserRole,
}: {
  initialPackages: SerializedPackageTemplate[];
  initialPendingContracts: SerializedPendingContract[];
  initialRequests: SerializedContractRequestItem[];
  currentUserRole: Role;
}) {
  const [packagesList, setPackagesList] = useState<SerializedPackageTemplate[]>(initialPackages);
  const [pendingContracts, setPendingContracts] =
    useState<SerializedPendingContract[]>(initialPendingContracts);
  const [requests, setRequests] = useState<SerializedContractRequestItem[]>(initialRequests);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [durationDays, setDurationDays] = useState('30');
  const [priceRupees, setPriceRupees] = useState('');
  const [adFeeRupees, setAdFeeRupees] = useState('0');
  const [includedAdBudgetRupees, setIncludedAdBudgetRupees] = useState('0');
  const [platformsText, setPlatformsText] = useState('Instagram, Facebook');
  const [exclusions, setExclusions] = useState('');
  const [paymentSchedule, setPaymentSchedule] = useState('100% advance');
  const [deliverables, setDeliverables] = useState<PackageDeliverableTemplate[]>([
    { serviceName: 'Monthly Reels', quantity: 12, period: 'monthly' },
    { serviceName: 'Static Posts', quantity: 8, period: 'monthly' },
  ]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isOwner = currentUserRole === 'super_admin';

  async function refreshAll() {
    const [pkgRes, ctRes, reqRes] = await Promise.all([
      fetch('/api/packages'),
      fetch('/api/contracts?pendingApprovalOnly=true'),
      fetch('/api/contracts/requests'),
    ]);
    if (pkgRes.ok) setPackagesList((await pkgRes.json()).data);
    if (ctRes.ok) setPendingContracts((await ctRes.json()).data);
    if (reqRes.ok) setRequests((await reqRes.json()).data);
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/packages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          description: description || null,
          durationDays: Number(durationDays || '30'),
          templatePricePaise: Math.round(Number(priceRupees || '0') * 100),
          adManagementFeePaise: Math.round(Number(adFeeRupees || '0') * 100),
          includedAdBudgetPaise: Math.round(Number(includedAdBudgetRupees || '0') * 100),
          platforms: platformsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          defaultDeliverables: deliverables.filter((d) => d.serviceName.trim().length >= 2),
          exclusions: exclusions || null,
          paymentSchedule: paymentSchedule || null,
          active: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Failed to create package template');
        return;
      }
      setName('');
      setDescription('');
      setPriceRupees('');
      await refreshAll();
    } catch {
      setError('Network error while creating template');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(pkg: SerializedPackageTemplate) {
    setError(null);
    const res = await fetch(`/api/packages/${pkg.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !pkg.active }),
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json?.error?.message ?? 'Failed to update package');
      return;
    }
    await refreshAll();
  }

  async function handleContractApproval(contractId: string, decision: 'approve' | 'reject') {
    setError(null);
    const res = await fetch(`/api/contracts/${contractId}/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json?.error?.message ?? 'Approval decision failed');
      return;
    }
    await refreshAll();
  }

  async function handleReviewRequest(
    requestId: string,
    status: 'approved' | 'rejected' | 'completed',
  ) {
    setError(null);
    const res = await fetch(`/api/contracts/requests/${requestId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const json = await res.json();
      setError(json?.error?.message ?? 'Failed to update request');
      return;
    }
    await refreshAll();
  }

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
          {error}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">
          Pending Owner Contract Approvals ({pendingContracts.length})
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          All manager-created contracts and price/discount/status edits wait here for Owner approval.
        </p>

        {pendingContracts.length === 0 ? (
          <p className="mt-4 text-sm text-slate-500">No contracts awaiting Owner approval.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {pendingContracts.map((c) => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {c.packageName}{' '}
                    <span className="text-xs font-normal text-slate-600">
                      ({formatInrFromPaise(c.netPricePaise)} • {c.startDate} to {c.endDate})
                    </span>
                  </p>
                  <Link
                    href={`/admin/clients/${c.clientId}`}
                    className="text-xs font-medium text-sky-700 hover:underline"
                  >
                    View Client & Details
                  </Link>
                  {c.pendingPatch && (
                    <p className="mt-1 font-mono text-[11px] text-amber-900">
                      Proposed edit: {JSON.stringify(c.pendingPatch)}
                    </p>
                  )}
                </div>
                {isOwner ? (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleContractApproval(c.id, 'approve')}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Check className="h-3.5 w-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleContractApproval(c.id, 'reject')}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700"
                    >
                      <X className="h-3.5 w-3.5" /> Reject
                    </button>
                  </div>
                ) : (
                  <span className="text-xs font-medium text-amber-800">Awaiting Owner</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-3 flex items-center gap-2">
          <MessageSquarePlus className="h-5 w-5 text-sky-600" />
          <h2 className="text-lg font-bold text-slate-900">
            Client Renewal & Add-on Requests ({requests.length})
          </h2>
        </div>

        {requests.length === 0 ? (
          <p className="text-sm text-slate-500">No client package requests submitted yet.</p>
        ) : (
          <div className="space-y-3">
            {requests.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 p-4 text-sm"
              >
                <div>
                  <p className="font-semibold text-slate-900">
                    {r.clientName} — {r.packageName}{' '}
                    <span className="ml-1 rounded bg-slate-100 px-2 py-0.5 text-xs uppercase">
                      {r.requestType}
                    </span>
                  </p>
                  <p className="mt-1 text-slate-700">{r.details}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Status: <span className="font-semibold">{r.status}</span>
                  </p>
                </div>
                {isOwner && r.status === 'open' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleReviewRequest(r.id, 'approved')}
                      className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReviewRequest(r.id, 'rejected')}
                      className="rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {isOwner ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <Package className="h-5 w-5 text-sky-600" />
            <h2 className="text-lg font-bold text-slate-900">Create Reusable Package Template</h2>
          </div>

          <form onSubmit={handleCreateTemplate} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="pk-name" className="mb-1 block text-xs font-medium text-slate-700">
                  Template Name
                </label>
                <input
                  id="pk-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Growth Social + Shoot"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="pk-price" className="mb-1 block text-xs font-medium text-slate-700">
                  Template Price (INR)
                </label>
                <input
                  id="pk-price"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={priceRupees}
                  onChange={(e) => setPriceRupees(e.target.value)}
                  placeholder="25000"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="pk-dur" className="mb-1 block text-xs font-medium text-slate-700">
                  Duration (Days)
                </label>
                <input
                  id="pk-dur"
                  type="number"
                  min="1"
                  required
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="pk-ad" className="mb-1 block text-xs font-medium text-slate-700">
                  Ad Management Fee (INR)
                </label>
                <input
                  id="pk-ad"
                  type="number"
                  min="0"
                  step="0.01"
                  value={adFeeRupees}
                  onChange={(e) => setAdFeeRupees(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="pk-ad-inc" className="mb-1 block text-xs font-medium text-slate-700">
                  Included Meta Ad Budget (INR)
                </label>
                <input
                  id="pk-ad-inc"
                  type="number"
                  min="0"
                  step="0.01"
                  value={includedAdBudgetRupees}
                  onChange={(e) => setIncludedAdBudgetRupees(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="pk-plat" className="mb-1 block text-xs font-medium text-slate-700">
                  Platforms
                </label>
                <input
                  id="pk-plat"
                  value={platformsText}
                  onChange={(e) => setPlatformsText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="pk-sched" className="mb-1 block text-xs font-medium text-slate-700">
                  Payment Schedule
                </label>
                <input
                  id="pk-sched"
                  value={paymentSchedule}
                  onChange={(e) => setPaymentSchedule(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="pk-desc" className="mb-1 block text-xs font-medium text-slate-700">
                  Description (Optional)
                </label>
                <input
                  id="pk-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="pk-excl" className="mb-1 block text-xs font-medium text-slate-700">
                  Exclusions (Optional)
                </label>
                <input
                  id="pk-excl"
                  value={exclusions}
                  onChange={(e) => setExclusions(e.target.value)}
                  placeholder="e.g. Ad spend paid directly by client"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase text-slate-600">
                  Default Deliverables
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setDeliverables((prev) => [
                      ...prev,
                      { serviceName: '', quantity: null, period: 'monthly' },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium"
                >
                  <Plus className="h-3 w-3" /> Add Deliverable
                </button>
              </div>
              {deliverables.map((d, idx) => (
                <div key={idx} className="grid gap-2 sm:grid-cols-12">
                  <input
                    value={d.serviceName}
                    onChange={(e) => {
                      const copy = [...deliverables];
                      copy[idx] = { ...copy[idx], serviceName: e.target.value };
                      setDeliverables(copy);
                    }}
                    placeholder="Service name"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-6"
                  />
                  <input
                    type="number"
                    min="1"
                    value={d.quantity ?? ''}
                    onChange={(e) => {
                      const copy = [...deliverables];
                      copy[idx] = {
                        ...copy[idx],
                        quantity: e.target.value ? Number(e.target.value) : null,
                      };
                      setDeliverables(copy);
                    }}
                    placeholder="Qty (optional)"
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-3"
                  />
                  <div className="flex gap-1.5 sm:col-span-3">
                    <select
                      value={d.period}
                      onChange={(e) => {
                        const copy = [...deliverables];
                        copy[idx] = {
                          ...copy[idx],
                          period: e.target.value as DeliverablePeriod,
                        };
                        setDeliverables(copy);
                      }}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="monthly">monthly</option>
                      <option value="weekly">weekly</option>
                      <option value="total">total</option>
                      <option value="one_time">one_time</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setDeliverables((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded-lg border border-slate-300 bg-white px-2 text-rose-600"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting ? 'Saving template...' : 'Save Package Template'}
            </button>
          </form>
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          Reusable package templates are managed exclusively by the Owner. You can view active
          templates below to propose contracts for your assigned clients.
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="text-lg font-bold text-slate-900">
          Reusable Package Templates ({packagesList.length})
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {packagesList.map((p) => (
            <div key={p.id} className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-slate-900">
                    {p.name}{' '}
                    <span className="text-xs font-normal text-slate-500">v{p.version}</span>
                  </h3>
                  <p className="mt-0.5 text-sm font-semibold text-sky-700">
                    {formatInrFromPaise(p.templatePricePaise)} / {p.durationDays} days
                    {p.includedAdBudgetPaise > 0 && (
                      <span className="ml-1.5 text-xs font-medium text-emerald-700">
                        (Includes {formatInrFromPaise(p.includedAdBudgetPaise)} Ad Budget)
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                      p.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {p.active ? 'Active' : 'Inactive'}
                  </span>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => handleToggleActive(p)}
                      aria-label={p.active ? `Deactivate ${p.name}` : `Activate ${p.name}`}
                      className="rounded-lg border border-slate-300 p-1.5 text-slate-600 hover:bg-slate-100"
                    >
                      <Power className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {p.description && <p className="mt-2 text-xs text-slate-600">{p.description}</p>}
              {p.defaultDeliverablesJson.length > 0 && (
                <ul className="mt-3 space-y-1 text-xs text-slate-700">
                  {p.defaultDeliverablesJson.map((d, i) => (
                    <li key={i}>
                      • {d.serviceName} ({d.quantity ?? 'Ongoing'} / {d.period})
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
