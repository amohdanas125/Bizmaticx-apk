'use client';

import { Building2, Link2, Plus, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';
import type { Role } from '@/modules/identity-access/types';
import {
  TEAM_DEPARTMENTS,
  type BranchOverviewRow,
  type BranchRecord,
  type BranchUserLinkView,
  type TeamDepartment,
  type TeamRecord,
} from '@/modules/multi-branch-teams/types';

export interface SerializedBranch extends Omit<BranchRecord, 'createdAt' | 'updatedAt'> {
  createdAt: string;
  updatedAt: string;
}

export interface SerializedTeam extends Omit<TeamRecord, 'createdAt' | 'updatedAt'> {
  createdAt: string;
  updatedAt: string;
}

export function BranchesManager({
  initialBranches,
  initialTeams,
  initialOverview,
  initialMemberships,
  staffUsers,
  clients,
  leads,
  currentUserRole,
}: {
  initialBranches: SerializedBranch[];
  initialTeams: SerializedTeam[];
  initialOverview: BranchOverviewRow[];
  initialMemberships: BranchUserLinkView[];
  staffUsers: { id: string; name: string; role: string }[];
  clients: { id: string; businessName: string }[];
  leads: { id: string; businessName: string }[];
  currentUserRole: Role;
}) {
  const isOwner = currentUserRole === 'super_admin';
  const [branchesList, setBranchesList] = useState<SerializedBranch[]>(initialBranches);
  const [teamsList, setTeamsList] = useState<SerializedTeam[]>(initialTeams);
  const [overview, setOverview] = useState<BranchOverviewRow[]>(initialOverview);
  const [memberships, setMemberships] = useState<BranchUserLinkView[]>(initialMemberships);

  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [branchCity, setBranchCity] = useState('');
  const [branchGstin, setBranchGstin] = useState('');
  const [isHq, setIsHq] = useState(false);

  const [teamBranchId, setTeamBranchId] = useState(initialBranches[0]?.id ?? '');
  const [teamName, setTeamName] = useState('');
  const [teamDept, setTeamDept] = useState<TeamDepartment>('video_production');
  const [teamLeadId, setTeamLeadId] = useState('');

  const [assignType, setAssignType] = useState<'user' | 'client' | 'lead'>('user');
  const [assignBranchId, setAssignBranchId] = useState(initialBranches[0]?.id ?? '');
  const [assignTeamId, setAssignTeamId] = useState('');
  const [assignTargetId, setAssignTargetId] = useState(staffUsers[0]?.id ?? '');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function refreshAll() {
    const [bRes, tRes, oRes, mRes] = await Promise.all([
      fetch('/api/branches'),
      fetch('/api/teams'),
      fetch('/api/branches/overview'),
      fetch('/api/branches/assignments'),
    ]);
    if (bRes.ok) setBranchesList((await bRes.json()).data ?? []);
    if (tRes.ok) setTeamsList((await tRes.json()).data ?? []);
    if (oRes.ok) setOverview((await oRes.json()).data ?? []);
    if (mRes.ok) setMemberships((await mRes.json()).data ?? []);
  }

  async function handleCreateBranch(e: React.FormEvent) {
    e.preventDefault();
    setBusyKey('branch');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/branches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: branchName,
          code: branchCode,
          city: branchCity,
          gstin: branchGstin || null,
          isHeadquarters: isHq,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to create branch');
        return;
      }
      await refreshAll();
      if (!teamBranchId) setTeamBranchId(json.data.id);
      if (!assignBranchId) setAssignBranchId(json.data.id);
      setBranchName('');
      setBranchCode('');
      setBranchCity('');
      setBranchGstin('');
      setIsHq(false);
      setSuccessMsg(`Branch "${json.data.name}" created.`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCreateTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!teamBranchId) return;
    setBusyKey('team');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/teams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          branchId: teamBranchId,
          name: teamName,
          department: teamDept,
          leadUserId: teamLeadId || null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to create team');
        return;
      }
      await refreshAll();
      setTeamName('');
      setSuccessMsg(`Team "${json.data.name}" created.`);
    } finally {
      setBusyKey(null);
    }
  }

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!assignBranchId || !assignTargetId) return;
    setBusyKey('assign');
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/branches/assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityType: assignType,
          branchId: assignBranchId,
          targetId: assignTargetId,
          teamId: assignType === 'user' ? assignTeamId || null : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Assignment failed');
        return;
      }
      await refreshAll();
      setSuccessMsg('Branch assignment updated.');
    } finally {
      setBusyKey(null);
    }
  }

  const teamsForAssignBranch = teamsList.filter((t) => t.branchId === assignBranchId);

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

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {overview.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 sm:col-span-2 lg:col-span-3">
            No branches configured yet.
          </div>
        ) : (
          overview.map((b) => (
            <div key={b.branchId} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-sky-600" />
                    <h2 className="font-bold text-slate-900">{b.name}</h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {b.code} • {b.city}
                  </p>
                </div>
                {b.isHeadquarters && (
                  <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-800">
                    HQ
                  </span>
                )}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-slate-600">
                <div>Staff: <strong className="text-slate-900">{b.staffCount}</strong></div>
                <div>Teams: <strong className="text-slate-900">{b.teamCount}</strong></div>
                <div>Clients: <strong className="text-slate-900">{b.clientsCount}</strong></div>
                <div>Leads: <strong className="text-slate-900">{b.leadsCount}</strong></div>
              </div>
              <div className="mt-3 border-t border-slate-100 pt-3 text-xs">
                <p className="text-slate-500">
                  Billed: <strong className="text-slate-900">{formatInrFromPaise(b.billedPaise)}</strong>
                </p>
                <p className="text-slate-500">
                  Collected: <strong className="text-emerald-700">{formatInrFromPaise(b.collectedPaise)}</strong>
                </p>
              </div>
            </div>
          ))
        )}
      </div>

      {isOwner && (
        <div className="grid gap-5 lg:grid-cols-3">
          <form
            onSubmit={handleCreateBranch}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-sky-600" />
              <h2 className="text-sm font-bold text-slate-900">Create Branch</h2>
            </div>
            <input
              required
              value={branchName}
              onChange={(e) => setBranchName(e.target.value)}
              placeholder="Branch Name (e.g. Mumbai HQ)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                value={branchCode}
                onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                placeholder="Code (BOM-HQ)"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
              />
              <input
                required
                value={branchCity}
                onChange={(e) => setBranchCity(e.target.value)}
                placeholder="City"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <input
              value={branchGstin}
              onChange={(e) => setBranchGstin(e.target.value)}
              placeholder="Optional Branch GSTIN"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={isHq}
                onChange={(e) => setIsHq(e.target.checked)}
                className="rounded border-slate-300"
              />
              Mark as Headquarters
            </label>
            <button
              type="submit"
              disabled={busyKey === 'branch'}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" /> Add Branch
            </button>
          </form>

          <form
            onSubmit={handleCreateTeam}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <UsersRound className="h-4 w-4 text-emerald-600" />
              <h2 className="text-sm font-bold text-slate-900">Create Team</h2>
            </div>
            <select
              value={teamBranchId}
              onChange={(e) => setTeamBranchId(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Select branch...</option>
              {branchesList.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <input
              required
              value={teamName}
              onChange={(e) => setTeamName(e.target.value)}
              placeholder="Team Name (e.g. Video Editing Squad)"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={teamDept}
              onChange={(e) => setTeamDept(e.target.value as TeamDepartment)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs uppercase"
            >
              {TEAM_DEPARTMENTS.map((d) => (
                <option key={d} value={d}>
                  {d.replace('_', ' ')}
                </option>
              ))}
            </select>
            <select
              value={teamLeadId}
              onChange={(e) => setTeamLeadId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Optional Team Lead...</option>
              {staffUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.role})
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busyKey === 'team' || branchesList.length === 0}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Team
            </button>
          </form>

          <form
            onSubmit={handleAssign}
            className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex items-center gap-2">
              <Link2 className="h-4 w-4 text-violet-600" />
              <h2 className="text-sm font-bold text-slate-900">Assign to Branch</h2>
            </div>
            <select
              aria-label="Assignment entity type"
              value={assignType}
              onChange={(e) => {
                const nextType = e.target.value as 'user' | 'client' | 'lead';
                setAssignType(nextType);
                if (nextType === 'user') setAssignTargetId(staffUsers[0]?.id ?? '');
                if (nextType === 'client') setAssignTargetId(clients[0]?.id ?? '');
                if (nextType === 'lead') setAssignTargetId(leads[0]?.id ?? '');
              }}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="user">Staff Member (+ Team)</option>
              <option value="client">Client Account</option>
              <option value="lead">CRM Lead</option>
            </select>
            <select
              aria-label="Assignment target branch"
              value={assignBranchId}
              onChange={(e) => {
                setAssignBranchId(e.target.value);
                setAssignTeamId('');
              }}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Select branch...</option>
              {branchesList.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {assignType === 'user' && (
              <select
                value={assignTeamId}
                onChange={(e) => setAssignTeamId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="">No specific team</option>
                {teamsForAssignBranch.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.department})
                  </option>
                ))}
              </select>
            )}
            <select
              aria-label="Assignment target record"
              value={assignTargetId}
              onChange={(e) => setAssignTargetId(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Select record...</option>
              {assignType === 'user' &&
                staffUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.role})
                  </option>
                ))}
              {assignType === 'client' &&
                clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.businessName}
                  </option>
                ))}
              {assignType === 'lead' &&
                leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.businessName}
                  </option>
                ))}
            </select>
            <button
              type="submit"
              disabled={busyKey === 'assign' || !assignBranchId || !assignTargetId}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              Save Assignment
            </button>
          </form>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3">
            <h2 className="text-sm font-bold text-slate-900">Teams Directory ({teamsList.length})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Team</th>
                  <th className="px-4 py-2.5">Branch</th>
                  <th className="px-4 py-2.5">Department</th>
                  <th className="px-4 py-2.5">Lead</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {teamsList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-5 text-center text-slate-500">
                      No teams created yet.
                    </td>
                  </tr>
                ) : (
                  teamsList.map((t) => (
                    <tr key={t.id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{t.name}</td>
                      <td className="px-4 py-2.5 text-slate-600">{t.branchName}</td>
                      <td className="px-4 py-2.5 uppercase text-slate-600">
                        {t.department.replace('_', ' ')}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">{t.leadUserName || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-200 px-5 py-3">
            <h2 className="text-sm font-bold text-slate-900">
              Staff Branch Assignments ({memberships.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2.5">Staff Member</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Branch</th>
                  <th className="px-4 py-2.5">Team</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {memberships.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-5 text-center text-slate-500">
                      No staff assigned to branches yet.
                    </td>
                  </tr>
                ) : (
                  memberships.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{m.userName}</td>
                      <td className="px-4 py-2.5 text-slate-600">{m.userRole}</td>
                      <td className="px-4 py-2.5 text-slate-700">{m.branchName}</td>
                      <td className="px-4 py-2.5 text-slate-600">{m.teamName || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
