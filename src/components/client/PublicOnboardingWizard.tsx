'use client';

import Link from 'next/link';
import { CheckCircle2, Rocket, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';

interface PreviewPackage {
  id: string;
  name: string;
  description: string | null;
  templatePricePaise: number;
  durationDays: number;
}

export function PublicOnboardingWizard({
  token,
  prefill,
}: {
  token: string;
  prefill: {
    inviteeName: string;
    inviteeEmail: string;
    inviteePhone: string;
    prefillBusinessName: string;
    prefillBillingAddress: string | null;
    prefillGstin: string | null;
    suggestedPackageId: string | null;
    packages: PreviewPackage[];
  };
}) {
  const [businessName, setBusinessName] = useState(prefill.prefillBusinessName);
  const [contactName, setContactName] = useState(prefill.inviteeName);
  const [phone, setPhone] = useState(prefill.inviteePhone);
  const [email, setEmail] = useState(prefill.inviteeEmail);
  const [billingAddress, setBillingAddress] = useState(prefill.prefillBillingAddress ?? '');
  const [gstin, setGstin] = useState(prefill.prefillGstin ?? '');
  const [brandBrief, setBrandBrief] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [instagramHandle, setInstagramHandle] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [requestedPackageId, setRequestedPackageId] = useState(prefill.suggestedPackageId ?? '');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completed, setCompleted] = useState<{
    businessName: string;
    username: string;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/onboarding/public/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessName,
          contactName,
          phone,
          email,
          billingAddress: billingAddress || null,
          gstin: gstin || null,
          brandBrief,
          targetAudience: targetAudience || null,
          instagramHandle: instagramHandle || null,
          websiteUrl: websiteUrl || null,
          requestedPackageId: requestedPackageId || null,
          username,
          password,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErrorMsg(json.error?.message || 'Unable to complete onboarding');
        return;
      }
      setCompleted(json.data);
    } finally {
      setSubmitting(false);
    }
  }

  if (completed) {
    return (
      <div className="rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-xl font-bold text-slate-900">
          Welcome to BizmaticX, {completed.businessName}!
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Your brand profile has been onboarded and your Client Portal login{' '}
          <span className="font-mono font-semibold text-slate-900">@{completed.username}</span> is
          now active.
        </p>
        <Link
          href="/login"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Sign In to Client Portal
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8"
    >
      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {errorMsg}
        </div>
      )}

      <div>
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
          1. Business & Billing Profile
        </h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ob-biz" className="mb-1 block text-xs font-medium text-slate-700">
              Business / Brand Name
            </label>
            <input
              id="ob-biz"
              required
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="ob-contact" className="mb-1 block text-xs font-medium text-slate-700">
              Contact Person
            </label>
            <input
              id="ob-contact"
              required
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="ob-phone" className="mb-1 block text-xs font-medium text-slate-700">
              Phone / WhatsApp
            </label>
            <input
              id="ob-phone"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="ob-email" className="mb-1 block text-xs font-medium text-slate-700">
              Billing Email
            </label>
            <input
              id="ob-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <input
            value={billingAddress}
            onChange={(e) => setBillingAddress(e.target.value)}
            placeholder="Billing Address (Optional)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            value={gstin}
            onChange={(e) => setGstin(e.target.value)}
            placeholder="GSTIN (Optional)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div>
        <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
          2. Brand Brief & Package Preference
        </h2>
        <div className="mt-3 space-y-3">
          <textarea
            id="ob-brief"
            rows={3}
            required
            minLength={5}
            value={brandBrief}
            onChange={(e) => setBrandBrief(e.target.value)}
            placeholder="Tell our creative team about your brand, products/services, and campaign goals..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              value={instagramHandle}
              onChange={(e) => setInstagramHandle(e.target.value)}
              placeholder="Instagram Handle (@brand)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="Website URL (Optional)"
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              aria-label="Preferred starter package"
              value={requestedPackageId}
              onChange={(e) => setRequestedPackageId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Select Plan Preference (Optional)</option>
              {prefill.packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({formatInrFromPaise(p.templatePricePaise)} / {p.durationDays}d)
                </option>
              ))}
            </select>
          </div>
          <input
            value={targetAudience}
            onChange={(e) => setTargetAudience(e.target.value)}
            placeholder="Target Audience / Cities (Optional)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-sky-600" />
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
            3. Set Your Portal Login Credentials
          </h2>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="ob-username" className="mb-1 block text-xs font-medium text-slate-700">
              Choose User ID
            </label>
            <input
              id="ob-username"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. zenith_portal"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="ob-password" className="mb-1 block text-xs font-medium text-slate-700">
              Create Password (min 8 chars)
            </label>
            <input
              id="ob-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Choose a strong password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>
      </div>

      <button
        type="submit"
        disabled={submitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
      >
        <Rocket className="h-4 w-4" />
        {submitting ? 'Activating Account...' : 'Complete Onboarding & Activate Portal'}
      </button>
    </form>
  );
}
