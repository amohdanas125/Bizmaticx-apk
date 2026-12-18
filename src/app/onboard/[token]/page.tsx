import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { PublicOnboardingWizard } from '@/components/client/PublicOnboardingWizard';
import { getDb } from '@/db';
import { getPublicOnboardingPreview } from '@/modules/client-onboarding/service';
import type { PublicOnboardingPreview } from '@/modules/client-onboarding/types';

export const dynamic = 'force-dynamic';

export default async function PublicOnboardingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  let preview: PublicOnboardingPreview | null = null;
  let errorMessage: string | null = null;

  try {
    preview = await getPublicOnboardingPreview(getDb(), token);
  } catch (err) {
    errorMessage =
      err instanceof Error ? err.message : 'This onboarding invite link is invalid or expired.';
  }

  if (!preview) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="max-w-md rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">Onboarding Link Unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">
            {errorMessage || 'This onboarding invite link is invalid or expired.'}
          </p>
          <Link
            href="/login"
            className="mt-6 inline-block rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
          >
            Go to Portal Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 py-10">
      <div className="mx-auto max-w-3xl space-y-6 bmx-animate-in">
        <div className="bmx-hero-mesh rounded-3xl p-6 text-center text-white shadow-lg sm:p-8">
          <div className="mb-4 flex justify-center">
            <BrandLogo tone="light" size="md" />
          </div>
          <span className="inline-block rounded-full border border-sky-400/30 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-200">
            BizmaticX Client Onboarding
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Complete Your Agency Setup
          </h1>
          <p className="mt-1.5 text-sm text-slate-300">
            Invited for <span className="font-semibold text-white">{preview.inviteeName}</span> •
            Set up your brand brief and portal credentials.
          </p>
        </div>

        <PublicOnboardingWizard
          token={token}
          prefill={{
            inviteeName: preview.inviteeName,
            inviteeEmail: preview.inviteeEmail,
            inviteePhone: preview.inviteePhone,
            prefillBusinessName: preview.prefillBusinessName,
            prefillBillingAddress: preview.prefillBillingAddress,
            prefillGstin: preview.prefillGstin,
            suggestedPackageId: preview.suggestedPackageId,
            packages: preview.packages,
          }}
        />
      </div>
    </div>
  );
}
