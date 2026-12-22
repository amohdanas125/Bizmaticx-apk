'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, Building2, LayoutGrid, Plus, Search, Table2 } from 'lucide-react';
import {
  ClientFinanceSummaryStrip,
  SendClientVoiceAlertButton,
  triggerClientVoiceAlertRequest,
} from '@/components/admin/ClientFinancialBadges';
import {
  DonutShareChart,
  HorizontalBarsChart,
  MotionGlassCard,
  type DonutSlice,
  type HorizontalBarItem,
} from '@/components/ui/GlassPrimitives';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import { CLIENT_STATUSES, type ClientStatus } from '@/modules/clients-packages/types';
import type { Role } from '@/modules/identity-access/types';

export interface SerializedClient {
  id: string;
  businessName: string;
  contactName: string;
  phone: string;
  email: string | null;
  billingAddress: string | null;
  gstin: string | null;
  status: ClientStatus;
  ownerUserId: string | null;
  notes: string | null;
  autoRemindersEnabled?: boolean;
  reminderMode?: 'auto_send' | 'draft_only' | 'paused';
  remindersPausedUntil?: string | null;
  remindersPauseReason?: string | null;
  activePackageName?: string | null;
  activeContractValuePaise?: number;
  totalBilledPaise?: number;
  totalPaidPaise?: number;
  outstandingPaise?: number;
  createdAt: string;
  updatedAt?: string;
}

const STATUS_BADGE: Record<ClientStatus, string> = {
  active: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70',
  prospect: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200/70',
  on_hold: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70',
  completed: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200',
  inactive: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70',
};

const AVATAR_TONES = [
  'from-indigo-600 to-blue-500',
  'from-emerald-600 to-teal-500',
  'from-violet-600 to-indigo-500',
  'from-sky-600 to-cyan-500',
];

const TIER_COLORS: Record<string, string> = {
  Dominate: '#4f46e5',
  Elevate: '#10b981',
  Ignite: '#06b6d4',
  Custom: '#8b5cf6',
};

export function ClientsManager({
  initialClients,
  currentUserRole,
  initialTierBreakdown = [],
}: {
  initialClients: SerializedClient[];
  currentUserRole: Role;
  initialTierBreakdown?: { label: string; valuePaise: number }[];
}) {
  const [clients, setClients] = useState<SerializedClient[]>(initialClients);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [status, setStatus] = useState<ClientStatus>('active');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sendingAlertClientId, setSendingAlertClientId] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const isOwner = currentUserRole === 'super_admin';
  const canCreate = isOwner || currentUserRole === 'admin_manager';

  async function handleSendVoiceAlert(clientId: string, bizName: string) {
    setVoiceNotice(null);
    setVoiceError(null);
    setSendingAlertClientId(clientId);
    try {
      const outcome = await triggerClientVoiceAlertRequest(clientId, bizName);
      if (outcome.ok) {
        setVoiceNotice(outcome.message);
      } else {
        setVoiceError(outcome.message);
      }
    } finally {
      setSendingAlertClientId(null);
    }
  }

  const topClientBars: HorizontalBarItem[] = [...clients]
    .filter((c) => (c.activeContractValuePaise ?? 0) > 0)
    .sort((a, b) => (b.activeContractValuePaise ?? 0) - (a.activeContractValuePaise ?? 0))
    .slice(0, 6)
    .map((c) => ({
      label: c.businessName,
      value: c.activeContractValuePaise ?? 0,
      formattedValue: formatInrFromPaise(c.activeContractValuePaise ?? 0),
      sublabel: c.activePackageName ? `• ${c.activePackageName}` : undefined,
    }));

  const totalPortfolioPaise = initialTierBreakdown.reduce((s, t) => s + t.valuePaise, 0);
  const tierSlices: DonutSlice[] = initialTierBreakdown.map((t) => ({
    label: t.label,
    value: t.valuePaise,
    formattedValue: formatInrFromPaise(t.valuePaise),
    color: TIER_COLORS[t.label] ?? '#6366f1',
  }));

  async function refreshClients(nextSearch = search, nextStatus = statusFilter) {
    const params = new URLSearchParams({ pageSize: '50' });
    if (nextSearch.trim()) params.set('search', nextSearch.trim());
    if (nextStatus) params.set('status', nextStatus);
    const res = await fetch(`/api/clients?${params.toString()}`);
    if (res.ok) {
      const json = await res.json();
      setClients(json.data);
    }
  }

  async function handleCreateClient(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/clients', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName,
          contactName,
          phone,
          email: email || null,
          billingAddress: billingAddress || null,
          status,
          notes: notes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Failed to create client');
        return;
      }

      setBusinessName('');
      setContactName('');
      setPhone('');
      setEmail('');
      setBillingAddress('');
      setNotes('');
      await refreshClients();
    } catch {
      setError('Network error while saving client');
    } finally {
      setSubmitting(false);
    }
  }

  if (currentUserRole === 'client') {
    return null;
  }

  return (
    <div className="space-y-6">
      {canCreate && (topClientBars.length > 0 || tierSlices.length > 0) && (
        <div className="grid gap-5 lg:grid-cols-12">
          <MotionGlassCard className="p-6 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">Retainer Value by Client</h2>
                <p className="text-xs text-slate-500">Top active client contracts ranked by MRR</p>
              </div>
              <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-[11px] font-bold text-indigo-700">
                {topClientBars.length} active
              </span>
            </div>
            <HorizontalBarsChart items={topClientBars} />
          </MotionGlassCard>

          <MotionGlassCard delay={0.06} className="flex flex-col justify-between p-6 lg:col-span-5">
            <div className="mb-3">
              <h2 className="text-sm font-extrabold text-slate-900">Share by Package Tier</h2>
              <p className="text-xs text-slate-500">Ignite, Elevate & Dominate split</p>
            </div>
            <DonutShareChart
              slices={tierSlices}
              centerValue={formatInrFromPaise(totalPortfolioPaise)}
              centerLabel="Active Value"
            />
          </MotionGlassCard>
        </div>
      )}

      {canCreate && (
        <div className="bmx-glass p-6">
          <div className="mb-4 flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">Add New Client</h2>
              <p className="text-xs text-slate-500">Create a brand workspace and billing profile</p>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleCreateClient} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="c-biz" className="mb-1 block text-xs font-semibold text-slate-700">
                Business / Brand Name
              </label>
              <input
                id="c-biz"
                required
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g. Urban Brew Cafe"
                className="w-full rounded-xl border border-slate-300/90 bg-white/80 px-3 py-2 text-sm outline-none"
              />
            </div>

            <div>
              <label htmlFor="c-contact" className="mb-1 block text-xs font-semibold text-slate-700">
                Contact Person
              </label>
              <input
                id="c-contact"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="e.g. Rohan Verma"
                className="w-full rounded-xl border border-slate-300/90 bg-white/80 px-3 py-2 text-sm outline-none"
              />
            </div>

            <div>
              <label htmlFor="c-phone" className="mb-1 block text-xs font-semibold text-slate-700">
                Phone / WhatsApp
              </label>
              <input
                id="c-phone"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98XXXXXXXX"
                className="w-full rounded-xl border border-slate-300/90 bg-white/80 px-3 py-2 text-sm outline-none"
              />
            </div>

            <div>
              <label htmlFor="c-email" className="mb-1 block text-xs font-semibold text-slate-700">
                Email (Optional)
              </label>
              <input
                id="c-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="billing@client.in"
                className="w-full rounded-xl border border-slate-300/90 bg-white/80 px-3 py-2 text-sm outline-none"
              />
            </div>

            <div>
              <label htmlFor="c-status" className="mb-1 block text-xs font-semibold text-slate-700">
                Status
              </label>
              <select
                id="c-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as ClientStatus)}
                className="w-full rounded-xl border border-slate-300/90 bg-white/80 px-3 py-2 text-sm outline-none"
              >
                {CLIENT_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="c-addr" className="mb-1 block text-xs font-semibold text-slate-700">
                Billing Address (Optional)
              </label>
              <input
                id="c-addr"
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
                placeholder="City, State"
                className="w-full rounded-xl border border-slate-300/90 bg-white/80 px-3 py-2 text-sm outline-none"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="c-notes" className="mb-1 block text-xs font-semibold text-slate-700">
                Notes (Optional)
              </label>
              <input
                id="c-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Brief agency notes"
                className="w-full rounded-xl border border-slate-300/90 bg-white/80 px-3 py-2 text-sm outline-none"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#1e1b4b] via-[#3730a3] to-[#047857] px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-indigo-950/15 transition hover:brightness-110 disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                {submitting ? 'Saving client...' : 'Create Client'}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="bmx-glass p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <div>
            <h3 className="text-base font-extrabold text-slate-900">Clients ({clients.length})</h3>
            <p className="text-xs text-slate-500">Click any brand card to open contracts & team access</p>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            <div className="relative min-w-0 flex-1 sm:flex-initial">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearch(val);
                  void refreshClients(val, statusFilter);
                }}
                placeholder="Search client..."
                className="w-full rounded-xl border border-slate-300/80 bg-white/80 py-1.5 pl-8 pr-3 text-xs outline-none sm:w-44"
              />
            </div>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => {
                const val = e.target.value;
                setStatusFilter(val);
                void refreshClients(search, val);
              }}
              className="rounded-xl border border-slate-300/80 bg-white/80 px-2.5 py-1.5 text-xs outline-none"
            >
              <option value="">All Statuses</option>
              {CLIENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st.replace('_', ' ')}
                </option>
              ))}
            </select>
            <div className="inline-flex rounded-xl border border-slate-200 bg-white/80 p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                aria-label="Cards view"
                className={`rounded-lg p-1.5 text-xs ${
                  viewMode === 'cards' ? 'bg-indigo-600 text-white' : 'text-slate-500'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                aria-label="Table view"
                className={`rounded-lg p-1.5 text-xs ${
                  viewMode === 'table' ? 'bg-indigo-600 text-white' : 'text-slate-500'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {voiceError && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {voiceError}
          </div>
        )}
        {voiceNotice && (
          <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
            {voiceNotice}
          </div>
        )}

        {clients.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-indigo-200 bg-white/50 p-8 text-center text-sm text-slate-500">
            No clients found for your account scope.
          </div>
        ) : viewMode === 'cards' ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {clients.map((c, idx) => {
              const initial = c.businessName.trim().charAt(0).toUpperCase() || 'C';
              const tone = AVATAR_TONES[idx % AVATAR_TONES.length];
              return (
                <div
                  key={c.id}
                  className="bmx-card-interactive flex flex-col justify-between p-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <div
                          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br ${tone} text-sm font-extrabold text-white shadow-sm`}
                        >
                          {initial}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate font-bold text-slate-900">{c.businessName}</p>
                          <p className="truncate text-xs text-slate-500">{c.contactName}</p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${STATUS_BADGE[c.status]}`}
                      >
                        {c.status.replace('_', ' ')}
                      </span>
                    </div>

                    <div className="mt-3 space-y-1 rounded-xl bg-white/70 p-2.5 text-xs text-slate-600 ring-1 ring-slate-200/60">
                      <p className="font-mono text-[11px] font-medium text-slate-800">{c.phone}</p>
                      {c.email && <p className="truncate text-[11px] text-slate-500">{c.email}</p>}
                      {c.billingAddress && (
                        <p className="truncate text-[11px] text-slate-500">{c.billingAddress}</p>
                      )}
                    </div>

                    {canCreate && (
                      <div className="mt-3">
                        <ClientFinanceSummaryStrip
                          monthlyPaise={c.activeContractValuePaise ?? 0}
                          paidPaise={c.totalPaidPaise ?? 0}
                          unpaidPaise={c.outstandingPaise ?? 0}
                        />
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 pt-1">
                    {c.activePackageName ? (
                      <span className="truncate rounded-lg bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800">
                        {c.activePackageName}
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">No active package</span>
                    )}
                    <div className="flex shrink-0 items-center gap-1.5">
                      {isOwner && (
                        <SendClientVoiceAlertButton
                          clientId={c.id}
                          businessName={c.businessName}
                          busy={sendingAlertClientId === c.id}
                          onSend={handleSendVoiceAlert}
                        />
                      )}
                      <Link
                        href={`/admin/clients/${c.id}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
                      >
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-white/80 bg-white/70">
            <table className="w-full text-left text-sm">
              <thead className="bg-indigo-50/60 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Business</th>
                  <th className="px-4 py-3">Contact</th>
                  {canCreate && <th className="px-4 py-3">Monthly / Paid / Unpaid</th>}
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70">
                {clients.map((c) => (
                  <tr key={c.id} className="hover:bg-white/80">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">{c.businessName}</p>
                      <p className="text-xs text-slate-500">{c.billingAddress || '—'}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      <p className="font-medium">{c.contactName}</p>
                      <p>{c.phone}</p>
                      {c.email && <p className="text-slate-500">{c.email}</p>}
                    </td>
                    {canCreate && (
                      <td className="px-4 py-3">
                        <ClientFinanceSummaryStrip
                          compact
                          monthlyPaise={c.activeContractValuePaise ?? 0}
                          paidPaise={c.totalPaidPaise ?? 0}
                          unpaidPaise={c.outstandingPaise ?? 0}
                        />
                      </td>
                    )}
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${STATUS_BADGE[c.status]}`}
                      >
                        {c.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {isOwner && (
                          <SendClientVoiceAlertButton
                            clientId={c.id}
                            businessName={c.businessName}
                            busy={sendingAlertClientId === c.id}
                            onSend={handleSendVoiceAlert}
                          />
                        )}
                        <Link
                          href={`/admin/clients/${c.id}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Open
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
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
