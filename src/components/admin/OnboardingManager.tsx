'use client';

import { Copy, ExternalLink, LinkIcon, UserPlus, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { OnboardingInviteRecord } from '@/modules/client-onboarding/types';

export interface SerializedOnboardingInvite
  extends Omit<OnboardingInviteRecord, 'expiresAt' | 'completedAt' | 'createdAt'> {
  expiresAt: string;
  completedAt: string | null;
  createdAt: string;
}

const STATUS_BADGES: Record<string, string> = {
  pending: 'bg-sky-100 text-sky-800',
  completed: 'bg-emerald-100 text-emerald-800',
  revoked: 'bg-rose-100 text-rose-800',
  expired: 'bg-slate-200 text-slate-600',
};

export function OnboardingManager({
  initialInvites,
  leads,
  branches,
  packages,
}: {
  initialInvites: SerializedOnboardingInvite[];
  leads: { id: string; businessName: string; contactName: string; phone: string; email: string | null }[];
  branches: { id: string; name: string }[];
  packages: { id: string; name: string }[];
}) {
  const [invites, setInvites] = useState<SerializedOnboardingInvite[]>(initialInvites);
  const [leadId, setLeadId] = useState('');
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '');
  const [inviteeName, setInviteeName] = useState('');
  const [inviteeEmail, setInviteeEmail] = useState('');
  const [inviteePhone, setInviteePhone] = useState('');
  const [suggestedPackageId, setSuggestedPackageId] = useState(packages[0]?.id ?? '');
  const [lastMintedLink, setLastMintedLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  function handleLeadSelect(selectedId: string) {
    setLeadId(selectedId);
    const l = leads.find((item) => item.id === selectedId);
    if (l) {
      setInviteeName(l.contactName);
      setInviteePhone(l.phone);
      if (l.email) setInviteeEmail(l.email);
    }
  }

  async function handleMintInvite(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/onboarding/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leadId: leadId || null,
          branchId: branchId || null,
          inviteeName,
          inviteeEmail,
          inviteePhone,
          suggestedPackageId: suggestedPackageId || null,
          expiresInDays: 7,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to generate invite link');
        return;
      }

      const created = json.data.invite as SerializedOnboardingInvite;
      const fullUrl =
        typeof window !== 'undefined'
          ? `${window.location.origin}${json.data.invitePath}`
          : json.data.invitePath;
      setInvites((prev) => [created, ...prev]);
      setLastMintedLink(fullUrl);
      setInviteeName('');
      setInviteeEmail('');
      setInviteePhone('');
      setLeadId('');
      setSuccessMsg('One-time client onboarding invite link generated.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(id: string) {
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/onboarding/invites/${id}/revoke`, { method: 'POST' });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to revoke invite');
        return;
      }
      setInvites((prev) => prev.map((i) => (i.id === id ? json.data : i)));
      setSuccessMsg('Onboarding invite revoked.');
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

      {lastMintedLink && (
        <div className="rounded-2xl border border-sky-300 bg-sky-50 p-4 text-xs shadow-sm">
          <p className="font-bold text-slate-900">
            Share This Single-Use Onboarding Link With Your Client:
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              readOnly
              aria-label="Generated onboarding invite URL"
              value={lastMintedLink}
              className="min-w-0 flex-1 rounded-lg border border-sky-200 bg-white px-3 py-1.5 font-mono text-xs text-slate-800"
            />
            <button
              type="button"
              onClick={() => void navigator.clipboard?.writeText(lastMintedLink)}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white"
            >
              <Copy className="h-3.5 w-3.5" /> Copy Link
            </button>
            <a
              href={lastMintedLink}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-3 py-1.5 font-semibold text-sky-700"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open Portal
            </a>
          </div>
        </div>
      )}

      <form
        onSubmit={handleMintInvite}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-sky-600" />
          <h2 className="text-sm font-bold text-slate-900">
            Generate Client Self-Onboarding Invite Link
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Prefill from CRM Lead (Optional)
            </label>
            <select
              value={leadId}
              onChange={(e) => handleLeadSelect(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">New Client / Custom</option>
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.businessName} ({l.contactName})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Branch</label>
            <select
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Default / Unassigned</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Suggested Starter Package
            </label>
            <select
              value={suggestedPackageId}
              onChange={(e) => setSuggestedPackageId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Client Chooses</option>
              {packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <input
            required
            value={inviteeName}
            onChange={(e) => setInviteeName(e.target.value)}
            placeholder="Client Contact Name"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            required
            type="email"
            value={inviteeEmail}
            onChange={(e) => setInviteeEmail(e.target.value)}
            placeholder="Client Email"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            required
            value={inviteePhone}
            onChange={(e) => setInviteePhone(e.target.value)}
            placeholder="Client Phone / WhatsApp"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
        </div>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          <LinkIcon className="h-3.5 w-3.5" />
          {busy ? 'Generating...' : 'Mint One-Time Onboarding Link'}
        </button>
      </form>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-5 py-3">
          <h2 className="text-sm font-bold text-slate-900">Onboarding Invites ({invites.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-2.5">Invitee</th>
                <th className="px-4 py-2.5">Branch / Plan</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Brief / Profile</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invites.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No onboarding invites sent yet.
                  </td>
                </tr>
              ) : (
                invites.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900">
                        {inv.clientName || inv.inviteeName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {inv.inviteeEmail} • {inv.inviteePhone}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {inv.branchName || 'All'} • {inv.suggestedPackageName || 'Flexible'}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                          STATUS_BADGES[inv.status] ?? 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-[11px] text-slate-600">
                      {inv.submittedProfileJson?.brandBrief ? (
                        <span>
                          {inv.submittedProfileJson.brandBrief.slice(0, 70)}
                          {inv.submittedProfileJson.instagramHandle
                            ? ` (${inv.submittedProfileJson.instagramHandle})`
                            : ''}
                        </span>
                      ) : (
                        `Expires ${new Date(inv.expiresAt).toLocaleDateString('en-IN')}`
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {inv.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(inv.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-50"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Revoke
                        </button>
                      )}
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
