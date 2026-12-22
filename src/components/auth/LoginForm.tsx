/* eslint-disable @next/next/no-img-element */
'use client';

import { useState } from 'react';
import { ArrowRight, Eye, EyeOff, KeyRound, Lock, ShieldCheck, UserCheck } from 'lucide-react';

type LoginStep = 'CREDENTIALS' | 'PASSWORD_CHANGE_REQUIRED' | 'MFA_REQUIRED';

interface Props {
  initialStep?: LoginStep;
  initialUsername?: string;
}

export function LoginForm({ initialStep = 'CREDENTIALS', initialUsername = '' }: Props) {
  const [step, setStep] = useState<LoginStep>(initialStep);
  const [identifier, setIdentifier] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [pendingMfaAfterReset, setPendingMfaAfterReset] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Login failed');
        return;
      }

      const status = json.data.status as 'AUTHENTICATED' | LoginStep;
      setPendingMfaAfterReset(Boolean(json.data.user?.mfaEnabled));
      if (status === 'PASSWORD_CHANGE_REQUIRED') {
        setStep('PASSWORD_CHANGE_REQUIRED');
        return;
      }
      if (status === 'MFA_REQUIRED') {
        setStep('MFA_REQUIRED');
        return;
      }
      window.location.href = new URL('/dashboard', window.location.origin).href;
    } catch {
      setError('Unable to reach server. Please check your connection.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: password,
          newPassword,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Unable to update password');
        return;
      }

      if (pendingMfaAfterReset) {
        setStep('MFA_REQUIRED');
        return;
      }
      window.location.href = new URL('/dashboard', window.location.origin).href;
    } catch {
      setError('Unable to update password right now.');
    } finally {
      setLoading(false);
    }
  }

  async function handleMfaSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/mfa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: mfaCode }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Invalid authenticator code');
        return;
      }
      window.location.href = new URL('/dashboard', window.location.origin).href;
    } catch {
      setError('Unable to verify authenticator code.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      data-bmx-solid="true"
      className="w-full rounded-3xl border border-slate-200 bg-white p-6 text-slate-900 shadow-[0_22px_48px_rgba(15,23,42,0.08)] sm:p-8"
    >
      <div className="mb-7 flex items-center gap-3.5">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-slate-50 shadow-xs ring-1 ring-slate-200">
          {step === 'CREDENTIALS' ? (
            <img src="/brand/bx-mark.png" alt="BizmaticX" className="h-8 w-8 object-contain" />
          ) : step === 'PASSWORD_CHANGE_REQUIRED' ? (
            <KeyRound className="h-5 w-5 text-indigo-600" />
          ) : (
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
          )}
        </div>
        <div>
          <h1 data-bmx-keep="true" className="text-xl font-extrabold tracking-tight text-slate-900">
            BizmaticX Portal
          </h1>
          <p data-bmx-keep="true" className="mt-0.5 flex items-center gap-1 text-xs font-medium text-slate-600">
            <Lock className="h-3 w-3 text-indigo-600" />
            {step === 'CREDENTIALS'
              ? 'Sign in with your User ID or Email'
              : step === 'PASSWORD_CHANGE_REQUIRED'
                ? 'First-login security: set your personal password'
                : 'Enter 6-digit MFA authenticator code'}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          {error}
        </div>
      )}

      {step === 'CREDENTIALS' && (
        <form onSubmit={handleLoginSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="identifier"
              data-bmx-keep="true"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
            >
              User ID or Email
            </label>
            <input
              id="identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="e.g. acme_client or owner@bizmaticx.com"
              className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              data-bmx-keep="true"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-700"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 pr-10 text-sm text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-indigo-600 focus:bg-white focus:ring-4 focus:ring-indigo-600/10"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="group mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1e1b4b] via-[#4338ca] to-[#059669] px-4 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-950/20 transition hover:brightness-110 disabled:opacity-60"
          >
            <span>{loading ? 'Signing in...' : 'Sign In'}</span>
            {!loading && <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />}
          </button>

          <p
            data-bmx-keep="true"
            className="flex items-center justify-center gap-1.5 pt-3 text-center text-xs text-slate-600"
          >
            <UserCheck className="h-3.5 w-3.5 shrink-0 text-slate-500" />
            Invite-only access — credentials are provided by BizmaticX Admin.
          </p>
        </form>
      )}

      {step === 'PASSWORD_CHANGE_REQUIRED' && (
        <form onSubmit={handlePasswordChange} className="space-y-4">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs font-medium text-amber-900">
            You logged in with a temporary password. Please set a strong personal password (min 8
            characters) to continue.
          </div>

          {!password && (
            <div>
              <label
                htmlFor="currentPassword"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
              >
                Current Temporary Password
              </label>
              <input
                id="currentPassword"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10"
              />
            </div>
          )}

          <div>
            <label htmlFor="newPassword" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
              New Personal Password
            </label>
            <input
              id="newPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10"
            />
          </div>

          <div>
            <label
              htmlFor="confirmPassword"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Confirm New Password
            </label>
            <input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-sm outline-none focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-gradient-to-r from-[#0b0f19] via-[#172554] to-[#1d4ed8] px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:brightness-110 disabled:opacity-60"
          >
            {loading ? 'Updating password...' : 'Save Password & Continue'}
          </button>
        </form>
      )}

      {step === 'MFA_REQUIRED' && (
        <form onSubmit={handleMfaSubmit} className="space-y-4">
          <div>
            <label htmlFor="mfaCode" className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600">
              6-Digit Authenticator Code
            </label>
            <input
              id="mfaCode"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder="123456"
              className="font-mono w-full rounded-xl border border-slate-300 bg-slate-50/70 px-3.5 py-3 text-center text-lg tracking-[0.35em] text-slate-900 outline-none focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/10"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-gradient-to-r from-[#0b0f19] via-[#172554] to-[#1d4ed8] px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:brightness-110 disabled:opacity-60"
          >
            {loading ? 'Verifying...' : 'Verify & Enter Portal'}
          </button>
        </form>
      )}
    </div>
  );
}
