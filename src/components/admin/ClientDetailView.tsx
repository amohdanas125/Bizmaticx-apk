'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Check, FileCheck2, PauseCircle, PlayCircle, Plus, Trash2, UserPlus, X } from 'lucide-react';
import {
  ClientFinanceSummaryStrip,
  SendClientVoiceAlertButton,
  triggerClientVoiceAlertRequest,
} from '@/components/admin/ClientFinancialBadges';
import { formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import type {
  ContractWithDeliverables,
  DeliverablePeriod,
  PackageDeliverableTemplate,
} from '@/modules/clients-packages/types';
import type { Role } from '@/modules/identity-access/types';
import type { SerializedClient } from './ClientsManager';

interface PackageOption {
  id: string;
  name: string;
  durationDays: number;
  templatePricePaise: number;
  adManagementFeePaise: number;
  includedAdBudgetPaise: number;
  platformsJson: string[];
  defaultDeliverablesJson: PackageDeliverableTemplate[];
  exclusions: string | null;
  paymentSchedule: string | null;
  version: number;
}

interface StaffOption {
  id: string;
  name: string;
  username: string;
  role: Role;
}

interface SerializedContract
  extends Omit<ContractWithDeliverables, 'approvedAt' | 'createdAt' | 'updatedAt'> {
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function ClientDetailView({
  client,
  initialContracts,
  assignedStaff,
  clientLogins,
  availablePackages,
  availableStaff,
  currentUserRole,
}: {
  client: SerializedClient;
  initialContracts: SerializedContract[];
  assignedStaff: { userId: string; name: string; username: string; role: Role }[];
  clientLogins: { id: string; name: string; username: string; status: string; mustChangePassword: boolean }[];
  availablePackages: PackageOption[];
  availableStaff: StaffOption[];
  currentUserRole: Role;
}) {
  const router = useRouter();
  const [contracts, setContracts] = useState<SerializedContract[]>(initialContracts);
  const [selectedPkgId, setSelectedPkgId] = useState('');
  const [packageName, setPackageName] = useState('');
  const [agreedRupees, setAgreedRupees] = useState('');
  const [discountRupees, setDiscountRupees] = useState('0');
  const [adFeeRupees, setAdFeeRupees] = useState('0');
  const [includedAdBudgetRupees, setIncludedAdBudgetRupees] = useState('0');
  const [durationDays, setDurationDays] = useState('30');
  const [startDate, setStartDate] = useState(getIstTodayIso());
  const [platformsText, setPlatformsText] = useState('Instagram, Facebook');
  const [exclusions, setExclusions] = useState('');
  const [paymentSchedule, setPaymentSchedule] = useState('');
  const [delivList, setDelivList] = useState<PackageDeliverableTemplate[]>([
    { serviceName: 'Monthly Reels', quantity: 12, period: 'monthly' },
  ]);
  const [staffIdToAssign, setStaffIdToAssign] = useState('');
  const [reminderMode, setReminderMode] = useState<'auto_send' | 'draft_only' | 'paused'>(
    client.reminderMode ?? 'auto_send',
  );
  const [savingReminderMode, setSavingReminderMode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sendingVoiceAlert, setSendingVoiceAlert] = useState(false);

  const isOwner = currentUserRole === 'super_admin';
  const canManage = isOwner || currentUserRole === 'admin_manager';

  async function handleSendVoiceAlert(clientId: string, bizName: string) {
    setError(null);
    setNotice(null);
    setSendingVoiceAlert(true);
    try {
      const outcome = await triggerClientVoiceAlertRequest(clientId, bizName);
      if (outcome.ok) {
        setNotice(outcome.message);
      } else {
        setError(outcome.message);
      }
    } finally {
      setSendingVoiceAlert(false);
    }
  }

  function handleSelectTemplate(pkgId: string) {
    setSelectedPkgId(pkgId);
    const tpl = availablePackages.find((p) => p.id === pkgId);
    if (!tpl) return;
    setPackageName(tpl.name);
    setAgreedRupees(String(tpl.templatePricePaise / 100));
    setAdFeeRupees(String(tpl.adManagementFeePaise / 100));
    setIncludedAdBudgetRupees(String(tpl.includedAdBudgetPaise / 100));
    setDurationDays(String(tpl.durationDays));
    setPlatformsText(tpl.platformsJson.join(', '));
    setExclusions(tpl.exclusions ?? '');
    setPaymentSchedule(tpl.paymentSchedule ?? '');
    setDelivList(
      tpl.defaultDeliverablesJson.length > 0
        ? tpl.defaultDeliverablesJson
        : [{ serviceName: 'Monthly Deliverables', quantity: null, period: 'monthly' }],
    );
  }

  async function refreshContracts() {
    const res = await fetch(`/api/contracts?clientId=${client.id}`);
    if (res.ok) {
      const json = await res.json();
      setContracts(json.data);
    }
  }

  async function handleAssignContract(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const agreedPaise = Math.round(Number(agreedRupees || '0') * 100);
      const discountPaise = Math.round(Number(discountRupees || '0') * 100);
      const adManagementFeePaise = Math.round(Number(adFeeRupees || '0') * 100);
      const includedAdBudgetPaise = Math.round(Number(includedAdBudgetRupees || '0') * 100);
      const platforms = platformsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/contracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: client.id,
          packageId: selectedPkgId || null,
          packageName,
          agreedPricePaise: agreedPaise,
          discountPaise,
          adManagementFeePaise,
          includedAdBudgetPaise,
          durationDays: Number(durationDays || '30'),
          startDate,
          platforms,
          exclusions: exclusions || null,
          paymentSchedule: paymentSchedule || null,
          deliverables: delivList.filter((d) => d.serviceName.trim().length >= 2),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Failed to assign contract');
        return;
      }

      setNotice(
        isOwner
          ? 'Package contract assigned and activated.'
          : 'Contract proposal submitted for Owner approval.',
      );
      await refreshContracts();
    } catch {
      setError('Network error while assigning contract');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApproval(contractId: string, decision: 'approve' | 'reject') {
    setError(null);
    const res = await fetch(`/api/contracts/${contractId}/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Approval failed');
      return;
    }
    await refreshContracts();
  }

  async function handleLifecycleChange(
    contractId: string,
    lifecycleStatus: 'active' | 'paused' | 'closed',
  ) {
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/contracts/${contractId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        lifecycleStatus,
        statusReason: `Updated to ${lifecycleStatus}`,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Update failed');
      return;
    }
    if (!isOwner) {
      setNotice('Status change proposed and queued for Owner approval.');
    }
    await refreshContracts();
  }

  async function handleUpdateUsage(deliverableId: string, nextCount: number) {
    setError(null);
    const res = await fetch(`/api/deliverables/${deliverableId}/usage`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ usageCount: Math.max(0, nextCount) }),
    });
    if (res.ok) {
      await refreshContracts();
    } else {
      const json = await res.json();
      setError(json?.error?.message ?? 'Failed to update usage');
    }
  }

  async function handleAssignStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!staffIdToAssign) return;
    const res = await fetch(`/api/clients/${client.id}/assignments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: staffIdToAssign }),
    });
    if (res.ok) {
      setStaffIdToAssign('');
      router.refresh();
    } else {
      const json = await res.json();
      setError(json?.error?.message ?? 'Failed to assign staff');
    }
  }

  async function handleRemoveStaff(userId: string) {
    const res = await fetch(`/api/clients/${client.id}/assignments`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    });
    if (res.ok) router.refresh();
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

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Client Profile</h2>
            {isOwner && (
              <SendClientVoiceAlertButton
                clientId={client.id}
                businessName={client.businessName}
                busy={sendingVoiceAlert}
                showLabel
                onSend={handleSendVoiceAlert}
              />
            )}
          </div>
          {canManage && (
            <div className="mt-3">
              <ClientFinanceSummaryStrip
                monthlyPaise={client.activeContractValuePaise ?? 0}
                paidPaise={client.totalPaidPaise ?? 0}
                unpaidPaise={client.outstandingPaise ?? 0}
              />
            </div>
          )}
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs text-slate-500">Contact Person</dt>
              <dd className="font-medium text-slate-900">{client.contactName}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Phone</dt>
              <dd className="font-medium text-slate-900">{client.phone}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Email</dt>
              <dd className="font-medium text-slate-900">{client.email || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Status</dt>
              <dd className="font-medium capitalize text-slate-900">{client.status.replace('_', ' ')}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-slate-500">Billing Address</dt>
              <dd className="text-slate-700">{client.billingAddress || '—'}</dd>
            </div>
            {canManage && (
              <div className="sm:col-span-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <dt className="text-xs font-semibold text-slate-800">
                      Automated Payment Reminder Mode
                    </dt>
                    <dd className="text-[11px] text-slate-500">
                      Controls scheduled email, WhatsApp, and push alerts until invoices are paid.
                    </dd>
                  </div>
                  <select
                    aria-label="Client payment reminder mode"
                    disabled={savingReminderMode}
                    value={reminderMode}
                    onChange={async (e) => {
                      const nextMode = e.target.value as 'auto_send' | 'draft_only' | 'paused';
                      setReminderMode(nextMode);
                      setSavingReminderMode(true);
                      setError(null);
                      try {
                        const res = await fetch(`/api/clients/${client.id}`, {
                          method: 'PATCH',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            reminderMode: nextMode,
                            autoRemindersEnabled: nextMode !== 'paused',
                          }),
                        });
                        if (!res.ok) {
                          const json = await res.json();
                          setError(json?.error?.message ?? 'Failed to update reminder mode');
                        } else {
                          setNotice(`Client payment reminder mode set to ${nextMode.replace('_', ' ')}.`);
                        }
                      } finally {
                        setSavingReminderMode(false);
                      }
                    }}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                  >
                    <option value="auto_send">Auto-Send (Recommended)</option>
                    <option value="draft_only">Draft Queue Only (VIP Review)</option>
                    <option value="paused">Paused (No Reminders)</option>
                  </select>
                </div>
              </div>
            )}
          </dl>
        </div>

        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h2 className="text-base font-bold text-slate-900">Client Portal Logins</h2>
            {clientLogins.length === 0 ? (
              <p className="mt-1 text-xs text-slate-500">No login created yet for this client.</p>
            ) : (
              <ul className="mt-2 space-y-1.5 text-xs">
                {clientLogins.map((u) => (
                  <li key={u.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                    <span className="font-mono font-semibold text-slate-800">@{u.username}</span>
                    <span className="text-slate-500">{u.status}</span>
                  </li>
                ))}
              </ul>
            )}
            {canManage && (
              <Link
                href="/admin/users"
                className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-sky-700 hover:underline"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Create / Reset Login in Users & Logins
              </Link>
            )}
          </div>

          <div className="border-t border-slate-200 pt-4">
            <h3 className="text-sm font-bold text-slate-900">Assigned Team</h3>
            <ul className="mt-2 space-y-1.5 text-xs">
              {assignedStaff.map((s) => (
                <li key={s.userId} className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
                  <span>
                    {s.name} <span className="text-slate-500">({s.role})</span>
                  </span>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => handleRemoveStaff(s.userId)}
                      aria-label={`Remove ${s.name}`}
                      className="text-rose-600 hover:text-rose-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {canManage && availableStaff.length > 0 && (
              <form onSubmit={handleAssignStaff} className="mt-2.5 flex gap-2">
                <select
                  aria-label="Select staff member"
                  value={staffIdToAssign}
                  onChange={(e) => setStaffIdToAssign(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Assign staff...</option>
                  {availableStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.role})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Assign
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      {canManage && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-5 w-5 text-sky-600" />
              <h2 className="text-lg font-bold text-slate-900">Assign Package / Custom Contract</h2>
            </div>
            {!isOwner && (
              <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-800">
                Requires Owner Approval Before Activation
              </span>
            )}
          </div>

          <form onSubmit={handleAssignContract} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label htmlFor="ct-tpl" className="mb-1 block text-xs font-medium text-slate-700">
                  Package Template (Optional)
                </label>
                <select
                  id="ct-tpl"
                  value={selectedPkgId}
                  onChange={(e) => handleSelectTemplate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Custom Client Package</option>
                  {availablePackages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatInrFromPaise(p.templatePricePaise)} / {p.durationDays}d)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="ct-name" className="mb-1 block text-xs font-medium text-slate-700">
                  Package / Contract Name
                </label>
                <input
                  id="ct-name"
                  required
                  value={packageName}
                  onChange={(e) => setPackageName(e.target.value)}
                  placeholder="e.g. Monthly Reels + Meta Ads"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ct-start" className="mb-1 block text-xs font-medium text-slate-700">
                  Start Date (IST)
                </label>
                <input
                  id="ct-start"
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ct-price" className="mb-1 block text-xs font-medium text-slate-700">
                  Agreed Fee (INR)
                </label>
                <input
                  id="ct-price"
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={agreedRupees}
                  onChange={(e) => setAgreedRupees(e.target.value)}
                  placeholder="25000"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ct-disc" className="mb-1 block text-xs font-medium text-slate-700">
                  Discount (INR)
                </label>
                <input
                  id="ct-disc"
                  type="number"
                  min="0"
                  step="0.01"
                  value={discountRupees}
                  onChange={(e) => setDiscountRupees(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ct-dur" className="mb-1 block text-xs font-medium text-slate-700">
                  Duration (Days)
                </label>
                <input
                  id="ct-dur"
                  type="number"
                  min="1"
                  required
                  value={durationDays}
                  onChange={(e) => setDurationDays(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ct-ad" className="mb-1 block text-xs font-medium text-slate-700">
                  Ad Management Fee (INR, separate from Ad Spend)
                </label>
                <input
                  id="ct-ad"
                  type="number"
                  min="0"
                  step="0.01"
                  value={adFeeRupees}
                  onChange={(e) => setAdFeeRupees(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ct-ad-inc" className="mb-1 block text-xs font-medium text-slate-700">
                  Included Ad Budget (INR, e.g. ₹5,000 in Dominate)
                </label>
                <input
                  id="ct-ad-inc"
                  type="number"
                  min="0"
                  step="0.01"
                  value={includedAdBudgetRupees}
                  onChange={(e) => setIncludedAdBudgetRupees(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ct-plat" className="mb-1 block text-xs font-medium text-slate-700">
                  Platforms (comma separated)
                </label>
                <input
                  id="ct-plat"
                  value={platformsText}
                  onChange={(e) => setPlatformsText(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label htmlFor="ct-sched" className="mb-1 block text-xs font-medium text-slate-700">
                  Payment Schedule
                </label>
                <input
                  id="ct-sched"
                  value={paymentSchedule}
                  onChange={(e) => setPaymentSchedule(e.target.value)}
                  placeholder="e.g. 100% advance on 1st"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase text-slate-600">
                  Contract Deliverables (leave quantity blank for ongoing/unlimited services)
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setDelivList((prev) => [
                      ...prev,
                      { serviceName: '', quantity: null, period: 'monthly' },
                    ])
                  }
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
                >
                  <Plus className="h-3 w-3" /> Add Item
                </button>
              </div>

              <div className="space-y-2">
                {delivList.map((item, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-12">
                    <input
                      placeholder="Service name (e.g. Reels, Shoot Visit)"
                      value={item.serviceName}
                      onChange={(e) => {
                        const copy = [...delivList];
                        copy[idx] = { ...copy[idx], serviceName: e.target.value };
                        setDelivList(copy);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-6"
                    />
                    <input
                      type="number"
                      min="1"
                      placeholder="Qty (optional)"
                      value={item.quantity ?? ''}
                      onChange={(e) => {
                        const copy = [...delivList];
                        copy[idx] = {
                          ...copy[idx],
                          quantity: e.target.value ? Number(e.target.value) : null,
                        };
                        setDelivList(copy);
                      }}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs sm:col-span-3"
                    />
                    <div className="flex gap-1.5 sm:col-span-3">
                      <select
                        value={item.period}
                        onChange={(e) => {
                          const copy = [...delivList];
                          copy[idx] = {
                            ...copy[idx],
                            period: e.target.value as DeliverablePeriod,
                          };
                          setDelivList(copy);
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
                        onClick={() => setDelivList((prev) => prev.filter((_, i) => i !== idx))}
                        className="rounded-lg border border-slate-300 bg-white px-2 text-rose-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {submitting
                ? 'Saving contract...'
                : isOwner
                  ? 'Assign & Activate Contract'
                  : 'Submit Contract for Owner Approval'}
            </button>
          </form>
        </div>
      )}

      <div className="space-y-4">
        <h2 className="text-lg font-bold text-slate-900">Contracts & Deliverables ({contracts.length})</h2>
        {contracts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
            No contracts assigned to this client yet.
          </div>
        ) : (
          contracts.map((c) => (
            <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-slate-900">{c.packageName}</h3>
                    <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700">
                      {c.displayStatus}
                    </span>
                    <span className="text-xs text-slate-500">v{c.version}</span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    {c.startDate} to {c.endDate} ({c.durationDays} days)
                    {c.renewalDate ? ` • Renewal: ${c.renewalDate}` : ''}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">
                    Net Fee:{' '}
                    <span data-bmx-keep="true" className="bmx-amt-monthly font-extrabold">
                      {formatInrFromPaise(c.netPricePaise)}
                    </span>{' '}
                    <span className="text-xs font-normal text-slate-500">
                      (Agreed {formatInrFromPaise(c.agreedPricePaise)} − Discount{' '}
                      {formatInrFromPaise(c.discountPaise)} • Non-GST
                      {c.includedAdBudgetPaise > 0
                        ? ` • Includes ${formatInrFromPaise(c.includedAdBudgetPaise)} Meta Ad Budget`
                        : ''}
                      )
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {isOwner && c.approvalStatus === 'pending_owner_approval' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleApproval(c.id, 'approve')}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        <Check className="h-3.5 w-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApproval(c.id, 'reject')}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                      >
                        <X className="h-3.5 w-3.5" /> Reject
                      </button>
                    </>
                  )}
                  {canManage && c.approvalStatus === 'approved' && c.lifecycleStatus === 'active' && (
                    <button
                      type="button"
                      onClick={() => handleLifecycleChange(c.id, 'paused')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <PauseCircle className="h-3.5 w-3.5" /> Pause
                    </button>
                  )}
                  {canManage && c.approvalStatus === 'approved' && c.lifecycleStatus === 'paused' && (
                    <button
                      type="button"
                      onClick={() => handleLifecycleChange(c.id, 'active')}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <PlayCircle className="h-3.5 w-3.5" /> Resume
                    </button>
                  )}
                </div>
              </div>

              {c.pendingPatch && (
                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Pending Owner approval for proposed edit: {JSON.stringify(c.pendingPatch)}
                </div>
              )}

              {c.deliverables.length > 0 && (
                <div className="mt-4 border-t border-slate-200 pt-4">
                  <p className="mb-2 text-xs font-semibold uppercase text-slate-500">Deliverables</p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {c.deliverables.map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-slate-900">{d.serviceName}</p>
                          <p className="text-slate-600">
                            {d.quantity === null
                              ? `Ongoing (${d.period}) • Used: ${d.usageCount}`
                              : `${d.usageCount} / ${d.quantity} used (${d.remainingCount} left • ${d.period})`}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleUpdateUsage(d.id, d.usageCount - 1)}
                            disabled={d.usageCount <= 0}
                            className="rounded border border-slate-300 bg-white px-2 py-0.5 font-bold disabled:opacity-40"
                          >
                            −
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateUsage(d.id, d.usageCount + 1)}
                            className="rounded border border-slate-300 bg-white px-2 py-0.5 font-bold"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
