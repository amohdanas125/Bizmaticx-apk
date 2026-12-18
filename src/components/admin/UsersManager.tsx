'use client';

import { useState } from 'react';
import { Copy, KeyRound, Plus, ShieldAlert, UserPlus } from 'lucide-react';
import type { Role, SafeUser, UserStatus } from '@/modules/identity-access/types';

interface SerializedUser extends Omit<SafeUser, 'lastLoginAt' | 'createdAt'> {
  lastLoginAt: string | null;
  createdAt: string;
}

interface IssuedCredential {
  username: string;
  temporaryPassword: string;
  name: string;
}

interface ClientOption {
  id: string;
  businessName: string;
  status: string;
}

export function UsersManager({
  initialUsers,
  availableClients,
  currentUserRole,
  currentUserId,
}: {
  initialUsers: SerializedUser[];
  availableClients: ClientOption[];
  currentUserRole: Role;
  currentUserId: string;
}) {
  const [users, setUsers] = useState<SerializedUser[]>(initialUsers);
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('client');
  const [clientId, setClientId] = useState('');
  const [customPassword, setCustomPassword] = useState('');
  const [issued, setIssued] = useState<IssuedCredential | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isOwner = currentUserRole === 'super_admin';

  async function refreshUsers() {
    const res = await fetch('/api/admin/users');
    if (res.ok) {
      const json = await res.json();
      setUsers(json.data);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setIssued(null);
    setSubmitting(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          username,
          email: email || null,
          phone: phone || null,
          role,
          clientId: role === 'client' ? clientId : null,
          temporaryPassword: customPassword || '',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Failed to create user');
        return;
      }

      setIssued({
        name: json.data.user.name,
        username: json.data.user.username,
        temporaryPassword: json.data.temporaryPassword,
      });
      setCopied(false);
      setName('');
      setUsername('');
      setEmail('');
      setPhone('');
      setClientId('');
      setCustomPassword('');
      await refreshUsers();
    } catch {
      setError('Network error while creating user');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPassword(user: SerializedUser) {
    setError(null);
    const res = await fetch(`/api/admin/users/${user.id}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to reset password');
      return;
    }
    setIssued({
      name: user.name,
      username: user.username,
      temporaryPassword: json.data.temporaryPassword,
    });
    setCopied(false);
    await refreshUsers();
  }

  async function handleToggleStatus(user: SerializedUser) {
    const nextStatus: UserStatus = user.status === 'active' ? 'suspended' : 'active';
    setError(null);
    const res = await fetch(`/api/admin/users/${user.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: nextStatus }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error?.message ?? 'Failed to update status');
      return;
    }
    await refreshUsers();
  }

  async function copyCredentials() {
    if (!issued) return;
    const text = `BizmaticX Portal Login\nName: ${issued.name}\nUser ID: ${issued.username}\nTemporary Password: ${issued.temporaryPassword}\nNote: You will be asked to change this password on first login.`;
    await navigator.clipboard.writeText(text);
    setCopied(true);
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2.5">
          <UserPlus className="h-5 w-5 text-sky-600" />
          <h2 className="text-lg font-bold text-slate-900">Create User ID & Temporary Password</h2>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"
          >
            {error}
          </div>
        )}

        {issued && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-emerald-900">
                  Credentials generated for {issued.name}
                </p>
                <p className="mt-1 text-xs text-emerald-800">
                  User ID: <span className="font-mono font-bold">{issued.username}</span> | Temporary
                  Password: <span className="font-mono font-bold">{issued.temporaryPassword}</span>
                </p>
                <p className="mt-1 text-[11px] text-emerald-700">
                  Copy and send these credentials securely. The password cannot be viewed again later.
                </p>
              </div>
              <button
                type="button"
                onClick={copyCredentials}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                <Copy className="h-3.5 w-3.5" />
                {copied ? 'Copied!' : 'Copy Credentials'}
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleCreateUser} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <label htmlFor="u-name" className="mb-1 block text-xs font-medium text-slate-700">
              Full Name / Company Contact
            </label>
            <input
              id="u-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Rahul Sharma"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label htmlFor="u-username" className="mb-1 block text-xs font-medium text-slate-700">
              User ID (Login Username)
            </label>
            <input
              id="u-username"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. acme_client"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label htmlFor="u-role" className="mb-1 block text-xs font-medium text-slate-700">
              Role
            </label>
            <select
              id="u-role"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500"
            >
              <option value="client">Client</option>
              <option value="employee">Employee / Freelancer</option>
              {isOwner && <option value="admin_manager">Admin / Manager</option>}
              {isOwner && <option value="super_admin">Super Admin / Owner</option>}
            </select>
          </div>

          <div>
            <label htmlFor="u-email" className="mb-1 block text-xs font-medium text-slate-700">
              Email (Optional)
            </label>
            <input
              id="u-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="client@company.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label htmlFor="u-phone" className="mb-1 block text-xs font-medium text-slate-700">
              Phone (Optional)
            </label>
            <input
              id="u-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98XXXXXXXX"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
            />
          </div>

          <div>
            <label htmlFor="u-pass" className="mb-1 block text-xs font-medium text-slate-700">
              Temp Password (blank = auto-generate)
            </label>
            <input
              id="u-pass"
              type="text"
              minLength={8}
              value={customPassword}
              onChange={(e) => setCustomPassword(e.target.value)}
              placeholder="Auto-generated strong password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
            />
          </div>

          {role === 'client' && (
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="u-client-id" className="mb-1 block text-xs font-medium text-slate-700">
                Link to Client Business (required for tenant isolation)
              </label>
              <select
                id="u-client-id"
                required
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-sky-500"
              >
                <option value="">
                  {availableClients.length === 0
                    ? 'No clients created yet — create a client under Clients first'
                    : 'Select a client...'}
                </option>
                {availableClients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.businessName} ({c.status})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="sm:col-span-2 lg:col-span-3">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Creating user...' : 'Create User & Generate Password'}
            </button>
          </div>
        </form>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-6 py-4">
          <h3 className="text-base font-semibold text-slate-900">Portal Accounts ({users.length})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Security</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/60">
                  <td className="px-4 py-3">
                    <p className="font-medium text-slate-900">{u.name}</p>
                    <p className="font-mono text-xs text-slate-500">@{u.username}</p>
                    {u.clientId && (
                      <p className="font-mono text-[11px] text-slate-400">Client: {u.clientId}</p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div>{u.mustChangePassword ? 'Temp password pending' : 'Password set'}</div>
                    <div>{u.mfaEnabled ? 'MFA Active' : 'MFA Off'}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
                        u.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleResetPassword(u)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <KeyRound className="h-3 w-3" />
                        Reset Temp Password
                      </button>
                      {isOwner && u.id !== currentUserId && (
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <ShieldAlert className="h-3 w-3" />
                          {u.status === 'active' ? 'Suspend' : 'Activate'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
