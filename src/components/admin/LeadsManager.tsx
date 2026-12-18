'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  MessageSquarePlus,
  Plus,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { formatInrFromPaise, getIstTodayIso } from '@/modules/clients-packages/lifecycle';
import type { CrmSummaryMetrics } from '@/modules/crm-leads/contracts';
import {
  LEAD_ACTIVITY_TYPES,
  LEAD_STAGES,
  type LeadActivityRecord,
  type LeadActivityType,
  type LeadRecord,
  type LeadStage,
} from '@/modules/crm-leads/types';
import type { Role } from '@/modules/identity-access/types';

export interface SerializedLead extends Omit<LeadRecord, 'convertedAt' | 'createdAt' | 'updatedAt'> {
  convertedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedLeadActivity extends Omit<LeadActivityRecord, 'createdAt'> {
  createdAt: string;
}

interface OwnerOption {
  id: string;
  name: string;
  role: string;
}

const STAGE_META: Record<LeadStage, { label: string; badgeClass: string }> = {
  new: { label: 'New', badgeClass: 'bg-sky-50 text-sky-700' },
  contacted: { label: 'Contacted', badgeClass: 'bg-indigo-50 text-indigo-700' },
  meeting: { label: 'Meeting', badgeClass: 'bg-violet-50 text-violet-700' },
  proposal_sent: { label: 'Proposal Sent', badgeClass: 'bg-amber-50 text-amber-800' },
  negotiation: { label: 'Negotiation', badgeClass: 'bg-orange-50 text-orange-800' },
  won: { label: 'Won', badgeClass: 'bg-emerald-50 text-emerald-700' },
  lost: { label: 'Lost', badgeClass: 'bg-rose-50 text-rose-700' },
};

const SOURCE_SUGGESTIONS = ['Instagram', 'Meta Ad', 'Referral', 'Website', 'WhatsApp', 'Cold Call'];

export function LeadsManager({
  initialLeads,
  initialSummary,
  ownerOptions,
  currentUserRole,
}: {
  initialLeads: SerializedLead[];
  initialSummary: CrmSummaryMetrics;
  ownerOptions: OwnerOption[];
  currentUserRole: Role;
}) {
  const isOwner = currentUserRole === 'super_admin';
  const todayIso = getIstTodayIso();

  const [leadsList, setLeadsList] = useState<SerializedLead[]>(initialLeads);
  const [filterStage, setFilterStage] = useState('');
  const [search, setSearch] = useState('');
  const [dueOnly, setDueOnly] = useState(false);

  const [showNew, setShowNew] = useState(false);
  const [businessName, setBusinessName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [source, setSource] = useState('Instagram');
  const [followUpDate, setFollowUpDate] = useState(todayIso);
  const [estRupees, setEstRupees] = useState('19999');
  const [assignedToUserId, setAssignedToUserId] = useState(ownerOptions[0]?.id ?? '');
  const [notes, setNotes] = useState('');

  const [activeLead, setActiveLead] = useState<SerializedLead | null>(null);
  const [activities, setActivities] = useState<SerializedLeadActivity[]>([]);
  const [activityType, setActivityType] = useState<LeadActivityType>('call');
  const [activityBody, setActivityBody] = useState('');
  const [loadingActivities, setLoadingActivities] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const openStages = new Set<LeadStage>([
    'new',
    'contacted',
    'meeting',
    'proposal_sent',
    'negotiation',
  ]);
  const liveSummary = {
    totalOpenLeads: leadsList.filter((l) => openStages.has(l.stage)).length || initialSummary.totalOpenLeads,
    newLeadsCount: leadsList.filter((l) => l.stage === 'new').length,
    followUpsDueCount: leadsList.filter(
      (l) => openStages.has(l.stage) && Boolean(l.followUpDate) && l.followUpDate! <= todayIso,
    ).length,
    wonLeadsCount: leadsList.filter((l) => l.stage === 'won').length,
  };

  const visibleLeads = leadsList.filter((lead) => {
    if (filterStage && lead.stage !== filterStage) return false;
    if (
      dueOnly &&
      !(openStages.has(lead.stage) && Boolean(lead.followUpDate) && lead.followUpDate! <= todayIso)
    ) {
      return false;
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (
        !lead.businessName.toLowerCase().includes(q) &&
        !lead.contactName.toLowerCase().includes(q) &&
        !lead.phone.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  async function handleCreateLead(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('create');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName,
          contactName,
          phone,
          email: email || null,
          source,
          stage: 'new',
          followUpDate: followUpDate || null,
          estimatedValuePaise: Math.round(Number(estRupees || '0') * 100),
          assignedToUserId: isOwner ? assignedToUserId || null : null,
          notes: notes || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to create lead');
        return;
      }
      const created = json.data as SerializedLead;
      setLeadsList((prev) => [created, ...prev]);
      setBusinessName('');
      setContactName('');
      setPhone('');
      setEmail('');
      setNotes('');
      setShowNew(false);
      setSuccessMsg(`Lead "${created.businessName}" added to pipeline.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleStageUpdate(lead: SerializedLead, nextStage: LeadStage) {
    setBusyId(lead.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stage: nextStage }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to update lead stage');
        return;
      }
      const updated = json.data as SerializedLead;
      setLeadsList((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
      setSuccessMsg(`Moved ${updated.businessName} to ${STAGE_META[updated.stage].label}.`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleConvert(lead: SerializedLead) {
    setBusyId(`convert-${lead.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/leads/${lead.id}/convert`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientStatus: 'active' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Conversion failed');
        return;
      }
      const data = json.data as { lead: SerializedLead; client: { id: string; businessName: string } };
      setLeadsList((prev) => prev.map((l) => (l.id === data.lead.id ? data.lead : l)));
      setSuccessMsg(`Converted "${data.client.businessName}" into an active Client.`);
    } finally {
      setBusyId(null);
    }
  }

  async function openActivities(lead: SerializedLead) {
    setActiveLead(lead);
    setActivities([]);
    setLoadingActivities(true);
    try {
      const res = await fetch(`/api/leads/${lead.id}/activities`);
      const json = await res.json();
      if (res.ok) {
        setActivities(json.data as SerializedLeadActivity[]);
      }
    } finally {
      setLoadingActivities(false);
    }
  }

  async function handleAddActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!activeLead || !activityBody.trim()) return;
    setBusyId(`act-${activeLead.id}`);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/leads/${activeLead.id}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ activityType, body: activityBody }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Failed to add activity note');
        return;
      }
      setActivities((prev) => [...prev, json.data as SerializedLeadActivity]);
      setActivityBody('');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Open Pipeline Leads</p>
          <p className="mt-1 text-xl font-bold text-slate-900">
            {leadsList.length === 0 ? 0 : liveSummary.totalOpenLeads}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">New Inquiries</p>
          <p className="mt-1 text-xl font-bold text-sky-700">{liveSummary.newLeadsCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Follow-ups Due Today / Overdue</p>
          <p className="mt-1 text-xl font-bold text-amber-700">{liveSummary.followUpsDueCount}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs text-slate-500">Won & Converted</p>
          <p className="mt-1 text-xl font-bold text-emerald-700">{liveSummary.wonLeadsCount}</p>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {successMsg}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search lead..."
              className="rounded-lg border border-slate-300 py-1.5 pl-8 pr-3 text-xs outline-none"
            />
          </div>

          <select
            aria-label="Filter stage"
            value={filterStage}
            onChange={(e) => setFilterStage(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs outline-none"
          >
            <option value="">All 7 Stages</option>
            {LEAD_STAGES.map((st) => (
              <option key={st} value={st}>
                {STAGE_META[st].label}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
            <input
              type="checkbox"
              checked={dueOnly}
              onChange={(e) => setDueOnly(e.target.checked)}
              className="rounded border-slate-300"
            />
            Due Follow-ups Only
          </label>
        </div>

        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          <Plus className="h-4 w-4" />
          New Lead
        </button>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreateLead}
          className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-3"
        >
          <div className="sm:col-span-3 flex items-center justify-between">
            <h2 className="font-semibold text-slate-900">Add CRM Lead</h2>
            <button
              type="button"
              onClick={() => setShowNew(false)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div>
            <label htmlFor="lead-biz" className="mb-1 block text-xs font-medium text-slate-700">
              Business / Brand Name
            </label>
            <input
              id="lead-biz"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="e.g. Urban Wellness Clinic"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="lead-contact" className="mb-1 block text-xs font-medium text-slate-700">
              Contact Person
            </label>
            <input
              id="lead-contact"
              required
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="e.g. Ananya Roy"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="lead-phone" className="mb-1 block text-xs font-medium text-slate-700">
              Phone / WhatsApp
            </label>
            <input
              id="lead-phone"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98XXXXXXXX"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="lead-email" className="mb-1 block text-xs font-medium text-slate-700">
              Email (Optional)
            </label>
            <input
              id="lead-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="founder@brand.in"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="lead-source" className="mb-1 block text-xs font-medium text-slate-700">
              Lead Source
            </label>
            <select
              id="lead-source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {SOURCE_SUGGESTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="lead-followup" className="mb-1 block text-xs font-medium text-slate-700">
              Next Follow-up Date
            </label>
            <input
              id="lead-followup"
              type="date"
              value={followUpDate}
              onChange={(e) => setFollowUpDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="lead-value" className="mb-1 block text-xs font-medium text-slate-700">
              Estimated Value (INR)
            </label>
            <input
              id="lead-value"
              type="number"
              min="0"
              step="1"
              value={estRupees}
              onChange={(e) => setEstRupees(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {isOwner && (
            <div>
              <label htmlFor="lead-owner" className="mb-1 block text-xs font-medium text-slate-700">
                Assign Lead Owner
              </label>
              <select
                id="lead-owner"
                value={assignedToUserId}
                onChange={(e) => setAssignedToUserId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {ownerOptions.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} ({o.role})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className={isOwner ? 'sm:col-span-1' : 'sm:col-span-2'}>
            <label htmlFor="lead-notes" className="mb-1 block text-xs font-medium text-slate-700">
              Notes
            </label>
            <input
              id="lead-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Package interest & requirements"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="sm:col-span-3 flex justify-end">
            <button
              type="submit"
              disabled={busyId === 'create'}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              {busyId === 'create' ? 'Saving...' : 'Save Lead'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Prospect / Source</th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Stage</th>
                <th className="px-4 py-3">Follow-Up & Value</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleLeads.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-slate-500">
                    No leads match this filter.
                  </td>
                </tr>
              ) : (
                visibleLeads.map((lead) => {
                  const isDue =
                    openStages.has(lead.stage) &&
                    Boolean(lead.followUpDate) &&
                    lead.followUpDate! <= todayIso;
                  return (
                    <tr key={lead.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-slate-900">{lead.businessName}</div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          Source: {lead.source}
                          {lead.assignedToName ? ` • Owner: ${lead.assignedToName}` : ''}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top text-slate-700">
                        <div className="font-medium">{lead.contactName}</div>
                        <div>{lead.phone}</div>
                        {lead.email && <div className="text-[11px] text-slate-400">{lead.email}</div>}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <select
                          aria-label={`Stage for ${lead.businessName}`}
                          disabled={busyId === lead.id || Boolean(lead.convertedClientId)}
                          value={lead.stage}
                          onChange={(e) => void handleStageUpdate(lead, e.target.value as LeadStage)}
                          className={`rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium ${STAGE_META[lead.stage].badgeClass}`}
                        >
                          {LEAD_STAGES.map((st) => (
                            <option key={st} value={st}>
                              {STAGE_META[st].label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="font-semibold text-slate-800">
                          Est: {formatInrFromPaise(lead.estimatedValuePaise)}
                        </div>
                        {lead.followUpDate && (
                          <div
                            className={`mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium ${
                              isDue ? 'text-rose-700' : 'text-slate-500'
                            }`}
                          >
                            <CalendarClock className="h-3 w-3" />
                            Follow-up: {lead.followUpDate}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openActivities(lead)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <MessageSquarePlus className="h-3.5 w-3.5" />
                            Activity
                          </button>

                          {lead.convertedClientId ? (
                            <Link
                              href={`/admin/clients/${lead.convertedClientId}`}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Client Profile
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          ) : (
                            lead.stage !== 'lost' && (
                              <button
                                type="button"
                                disabled={busyId === `convert-${lead.id}`}
                                onClick={() => void handleConvert(lead)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                Convert to Client
                              </button>
                            )
                          )}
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

      {activeLead && (
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h3 className="font-semibold text-slate-900">
                Activity Log — {activeLead.businessName}
              </h3>
              <p className="text-xs text-slate-500">
                {activeLead.contactName} • {activeLead.phone}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveLead(null)}
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 space-y-2">
            {loadingActivities ? (
              <p className="text-xs text-slate-500">Loading history...</p>
            ) : activities.length === 0 ? (
              <p className="text-xs text-slate-500">No activities logged yet.</p>
            ) : (
              activities.map((a) => (
                <div key={a.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-800">{a.authorName}</span>
                    <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-medium capitalize text-slate-700">
                      {a.activityType.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{a.body}</p>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleAddActivity} className="mt-4 flex flex-wrap gap-2">
            <select
              value={activityType}
              onChange={(e) => setActivityType(e.target.value as LeadActivityType)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              {LEAD_ACTIVITY_TYPES.filter((t) => t !== 'converted' && t !== 'stage_change').map(
                (t) => (
                  <option key={t} value={t}>
                    {t.toUpperCase()}
                  </option>
                ),
              )}
            </select>
            <input
              required
              value={activityBody}
              onChange={(e) => setActivityBody(e.target.value)}
              placeholder="Log call summary, meeting outcome, or next step..."
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none"
            />
            <button
              type="submit"
              disabled={busyId === `act-${activeLead.id}`}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Add Log
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
