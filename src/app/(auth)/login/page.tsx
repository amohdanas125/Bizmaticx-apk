/* eslint-disable @next/next/no-img-element */
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { BellRing, Clapperboard, Lock, Sparkles, TrendingUp } from 'lucide-react';
import { LoginForm } from '@/components/auth/LoginForm';
import { getServerAuthContext } from '@/modules/identity-access/auth-server';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const ctx = await getServerAuthContext();

  if (ctx && !ctx.mustChangePassword && (!ctx.mfaEnabled || ctx.mfaVerified)) {
    redirect('/dashboard');
  }

  const initialStep = ctx?.mustChangePassword
    ? 'PASSWORD_CHANGE_REQUIRED'
    : ctx && ctx.mfaEnabled && !ctx.mfaVerified
      ? 'MFA_REQUIRED'
      : 'CREDENTIALS';

  return (
    <main className="min-h-screen overflow-x-hidden p-3 sm:p-5 lg:grid lg:grid-cols-12 lg:gap-5">
      {/* Left Neumorphic Accent Showcase */}
      <section
        data-bmx-accent-surface="true"
        className="bmx-hero-indigo relative flex flex-col justify-between rounded-3xl px-6 py-7 sm:px-10 sm:py-9 lg:col-span-6 lg:px-12 lg:py-10"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            data-bmx-solid="true"
            className="inline-flex items-center rounded-2xl bg-white px-4 py-2 shadow-lg ring-1 ring-black/10"
          >
            <img
              src="/brand/bx-wordmark-light.png"
              alt="BizmaticX — Innovate, Create, Grow"
              className="h-9 w-auto object-contain sm:h-11"
            />
          </div>
          <span className="bmx-on-accent-text inline-flex items-center gap-1.5 rounded-full border border-current/25 bg-black/15 px-3 py-1 text-[11px] font-semibold">
            <Sparkles className="h-3 w-3" /> Studio OS
          </span>
        </div>

        <div className="my-7 max-w-lg space-y-5 lg:my-0">
          <div className="space-y-3">
            <p className="bmx-on-accent-muted text-xs font-bold uppercase tracking-[0.18em]">
              Digital Agency Command Center
            </p>
            <h2 className="bmx-on-accent-text text-2xl font-extrabold leading-tight tracking-tight sm:text-4xl">
              Every retainer, reel, shoot &amp; invoice — synced in one soft workspace.
            </h2>
            <p className="bmx-on-accent-muted text-sm leading-relaxed">
              Manage Ignite, Elevate, and Dominate retainers, Meta Ad spend separation, client
              approvals, and automated payment follow-ups with zero spreadsheets.
            </p>
          </div>

          <div className="hidden gap-3 sm:grid sm:grid-cols-3 lg:grid-cols-1">
            <div className="flex items-start gap-3.5 rounded-2xl border border-current/15 bg-black/15 p-4 backdrop-blur-md">
              <div className="bmx-on-accent-text flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/15">
                <BellRing className="h-4 w-4" />
              </div>
              <div>
                <p className="bmx-on-accent-text text-sm font-bold">Notify Until Paid + Sound Push</p>
                <p className="bmx-on-accent-muted mt-0.5 text-xs">
                  Polite Email, WhatsApp &amp; device push reminders with 1-click UTR pay links.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-2xl border border-current/15 bg-black/15 p-4 backdrop-blur-md">
              <div className="bmx-on-accent-text flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/15">
                <TrendingUp className="h-4 w-4" />
              </div>
              <div>
                <p className="bmx-on-accent-text text-sm font-bold">Live Operating Profit &amp; Analytics</p>
                <p className="bmx-on-accent-muted mt-0.5 text-xs">
                  Tracks agency fees separately from client ad budgets and freelancer payouts.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 rounded-2xl border border-current/15 bg-black/15 p-4 backdrop-blur-md">
              <div className="bmx-on-accent-text flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-black/15">
                <Clapperboard className="h-4 w-4" />
              </div>
              <div>
                <p className="bmx-on-accent-text text-sm font-bold">Isolated Client Studio Portal</p>
                <p className="bmx-on-accent-muted mt-0.5 text-xs">
                  Clients confirm shoots, approve reels, download PDFs, and pay effortlessly.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="bmx-on-accent-muted hidden items-center gap-4 border-t border-current/15 pt-4 text-xs lg:flex">
          <span className="bmx-on-accent-text inline-flex items-center gap-1.5 font-semibold">
            <Lock className="h-3.5 w-3.5" /> Tenant-Isolated Portal
          </span>
          <span>•</span>
          <span>TOTP MFA Ready</span>
          <span>•</span>
          <span>Immutable Audit Logs</span>
        </div>
      </section>

      {/* Right Frosted Glass Authentication Canvas */}
      <section className="flex flex-1 flex-col items-center justify-center px-2 py-8 sm:px-6 lg:col-span-6 lg:py-10">
        <div className="w-full max-w-md bmx-animate-in">
          <LoginForm initialStep={initialStep} initialUsername={ctx?.username ?? ''} />
          <nav
            aria-label="Legal and support links"
            className="mt-4 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-medium text-slate-500"
          >
            <Link href="/policies#services" className="hover:underline">
              Services &amp; Pricing
            </Link>
            <span>•</span>
            <Link href="/policies#terms" className="hover:underline">
              Terms
            </Link>
            <span>•</span>
            <Link href="/policies#privacy" className="hover:underline">
              Privacy
            </Link>
            <span>•</span>
            <Link href="/policies#refund" className="hover:underline">
              Refund Policy
            </Link>
            <span>•</span>
            <Link href="/policies#contact" className="hover:underline">
              Contact Us
            </Link>
          </nav>
        </div>
      </section>
    </main>
  );
}
