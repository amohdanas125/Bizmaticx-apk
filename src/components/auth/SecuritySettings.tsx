'use client';

import { useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import type { Role } from '@/modules/identity-access/types';

export function SecuritySettings({
  role,
  mfaEnabled: initialMfaEnabled,
}: {
  role: Role;
  mfaEnabled: boolean;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const [mfaEnabled, setMfaEnabled] = useState(initialMfaEnabled);
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaMsg, setMfaMsg] = useState<string | null>(null);
  const [mfaErr, setMfaErr] = useState<string | null>(null);

  const canUseMfa = role !== 'client';

  async function handlePasswordUpdate(e: React.FormEvent) {
    e.preventDefault();
    setPwdErr(null);
    setPwdMsg(null);
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    const json = await res.json();
    if (!res.ok) {
      setPwdErr(json?.error?.message ?? 'Failed to change password');
      return;
    }
    setCurrentPassword('');
    setNewPassword('');
    setPwdMsg('Password updated successfully.');
  }

  async function handleSetupMfa() {
    setMfaErr(null);
    setMfaMsg(null);
    const res = await fetch('/api/auth/mfa/setup', { method: 'POST' });
    const json = await res.json();
    if (!res.ok) {
      setMfaErr(json?.error?.message ?? 'Failed to initialize MFA');
      return;
    }
    setMfaSecret(json.data.secret);
    setOtpauthUri(json.data.otpauthUri);
  }

  async function handleVerifyMfa(e: React.FormEvent) {
    e.preventDefault();
    setMfaErr(null);
    const res = await fetch('/api/auth/mfa/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: mfaCode }),
    });
    const json = await res.json();
    if (!res.ok) {
      setMfaErr(json?.error?.message ?? 'Invalid authenticator code');
      return;
    }
    setMfaEnabled(true);
    setMfaSecret(null);
    setOtpauthUri(null);
    setMfaCode('');
    setMfaMsg('TOTP Authenticator MFA is now active on your account.');
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-4 flex items-center gap-2.5">
          <KeyRound className="h-5 w-5 text-sky-600" />
          <h2 className="text-lg font-semibold text-slate-900">Change Password</h2>
        </div>

        {pwdErr && (
          <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {pwdErr}
          </div>
        )}
        {pwdMsg && (
          <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
            {pwdMsg}
          </div>
        )}

        <form onSubmit={handlePasswordUpdate} className="space-y-4">
          <div>
            <label htmlFor="sec-cur" className="mb-1 block text-xs font-medium text-slate-700">
              Current Password
            </label>
            <input
              id="sec-cur"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
            />
          </div>
          <div>
            <label htmlFor="sec-new" className="mb-1 block text-xs font-medium text-slate-700">
              New Password (min 8 chars)
            </label>
            <input
              id="sec-new"
              type="password"
              minLength={8}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-sky-500"
            />
          </div>
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            Update Password
          </button>
        </form>
      </div>

      {canUseMfa && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex items-center gap-2.5">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <h2 className="text-lg font-semibold text-slate-900">Two-Factor Authentication (TOTP)</h2>
          </div>

          {mfaErr && (
            <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {mfaErr}
            </div>
          )}
          {mfaMsg && (
            <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {mfaMsg}
            </div>
          )}

          <p className="mb-4 text-sm text-slate-600">
            Status:{' '}
            <span className="font-semibold text-slate-900">
              {mfaEnabled ? 'Enabled (Active)' : 'Not Enabled'}
            </span>
          </p>

          {!mfaSecret ? (
            <button
              type="button"
              onClick={handleSetupMfa}
              className="rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-100"
            >
              {mfaEnabled ? 'Rotate Authenticator Secret' : 'Enable Authenticator App MFA'}
            </button>
          ) : (
            <form onSubmit={handleVerifyMfa} className="space-y-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                <p className="font-semibold text-slate-800">
                  Add this secret key to Google Authenticator / Authy:
                </p>
                <p className="mt-1 break-all font-mono text-sm font-bold text-slate-900">
                  {mfaSecret}
                </p>
                {otpauthUri && (
                  <p className="mt-2 break-all font-mono text-[11px] text-slate-500">
                    {otpauthUri}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="sec-mfa" className="mb-1 block text-xs font-medium text-slate-700">
                  Enter 6-digit code from app to activate
                </label>
                <input
                  id="sec-mfa"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm tracking-widest outline-none focus:border-sky-500"
                />
              </div>

              <button
                type="submit"
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
              >
                Verify & Activate MFA
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
