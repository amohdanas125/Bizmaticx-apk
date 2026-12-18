import Link from 'next/link';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '@/components/layout/BrandLogo';
import { PublicPayInvoiceView } from '@/components/client/PublicPayInvoiceView';
import { getDb } from '@/db';
import {
  getPublicInvoicePreviewByToken,
  type PublicInvoicePreview,
} from '@/modules/billing-payments/pay-links';

export const dynamic = 'force-dynamic';

export default async function PublicPayInvoicePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  let preview: PublicInvoicePreview | null = null;
  let errorMessage: string | null = null;

  try {
    preview = await getPublicInvoicePreviewByToken(getDb(), token);
  } catch (err) {
    errorMessage =
      err instanceof Error ? err.message : 'This invoice payment link is invalid or expired.';
  }

  if (!preview) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="bmx-card max-w-md p-8 text-center">
          <AlertTriangle className="mx-auto h-10 w-10 text-amber-500" />
          <h1 className="mt-4 text-lg font-bold text-slate-900">Payment Link Unavailable</h1>
          <p className="mt-2 text-sm text-slate-600">
            {errorMessage || 'This invoice payment link is invalid or expired.'}
          </p>
          <Link
            href="/login"
            className="mt-6 inline-block rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
          >
            Sign In to Client Portal
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen px-4 py-8 sm:py-12">
      <div className="mx-auto max-w-2xl space-y-6 bmx-animate-in">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <BrandLogo tone="dark" size="sm" />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-800">
            <ShieldCheck className="h-3.5 w-3.5" /> Encrypted Invoice Link
          </span>
        </div>

        <PublicPayInvoiceView token={token} initialPreview={preview} />

        <p className="text-center text-xs text-slate-500">
          Want to view all invoices, deliverables, and ad reports?{' '}
          <Link href="/login" className="font-semibold text-slate-900 underline">
            Open BizmaticX Client Portal
          </Link>
        </p>
      </div>
    </div>
  );
}
