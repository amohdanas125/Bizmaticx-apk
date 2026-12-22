import Link from 'next/link';
import { ArrowLeft, Mail, Phone, ShieldCheck } from 'lucide-react';
import { DEFAULT_BIZMATICX_PACKAGES } from '@/modules/clients-packages/seed-packages';
import { formatInrFromPaise } from '@/modules/clients-packages/lifecycle';

export default function PublicPoliciesPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-6 sm:py-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">
            BizmaticX Digital Marketing Agency
          </p>
          <h1 className="mt-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">
            Services, Policies &amp; Support
          </h1>
          <p className="mt-1 text-xs text-slate-600">
            Official client billing policies and INR service pricing for https://app.bizmaticx.in
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Portal Login
        </Link>
      </div>

      {/* Pricing & Services in INR */}
      <section
        id="services"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-indigo-600" />
          <h2 className="text-lg font-bold text-slate-900">
            Agency Retainer Packages (INR Pricing)
          </h2>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          BizmaticX delivers monthly creative production, video shoots, graphic design, and Meta Ads
          campaign management for business clients across India.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {DEFAULT_BIZMATICX_PACKAGES.map((pkg) => (
            <div
              key={pkg.name}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div>
                <h3 className="text-base font-extrabold text-slate-900">{pkg.name}</h3>
                <p className="mt-1 text-xl font-extrabold text-indigo-700">
                  {formatInrFromPaise(pkg.templatePricePaise)}
                  <span className="text-xs font-medium text-slate-500"> / 30 days</span>
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-600">{pkg.description}</p>
              </div>
              <p className="mt-3 border-t border-slate-200 pt-2 text-[11px] text-slate-500">
                Schedule: {pkg.paymentSchedule}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Terms & Conditions */}
      <section id="terms" className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <h2 className="text-base font-bold text-slate-900">Terms &amp; Conditions</h2>
        <div className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600">
          <p>
            Services commence upon package agreement and advance invoice settlement as specified on
            your client contract and issued Non-GST invoice.
          </p>
          <p>
            All client portal deliverables, shoot schedules, revision feedback, and billing receipts
            are tracked digitally inside BizmaticX Studio Portal. Third-party ad platform budgets
            are billed separately unless explicitly included (e.g., Dominate tier allowance).
          </p>
        </div>
      </section>

      {/* Refund & Cancellation Policy */}
      <section
        id="refund"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <h2 className="text-base font-bold text-slate-900">Refund &amp; Cancellation Policy</h2>
        <div className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600">
          <p>
            Monthly retainers may be cancelled before the start of the next 30-day billing cycle via
            your BizmaticX Support Desk or written email notice.
          </p>
          <p>
            Once production work, shoots, or ad campaign setup has commenced for the active cycle,
            completed service fees are non-refundable. Duplicate transactions or erroneous gateway
            charges verified by reconciliation are refunded back to the original payment method
            within 5–7 business days.
          </p>
        </div>
      </section>

      {/* Privacy Policy */}
      <section
        id="privacy"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <h2 className="text-base font-bold text-slate-900">Privacy Policy</h2>
        <div className="mt-2 space-y-2 text-xs leading-relaxed text-slate-600">
          <p>
            BizmaticX collects only account contact information, brand creative assets, and invoice
            payment references needed to deliver contracted marketing services and generate official
            receipts.
          </p>
          <p>
            Card, UPI, and bank credentials during online checkout are processed securely by
            Cashfree Payments and are never stored on BizmaticX servers.
          </p>
        </div>
      </section>

      {/* Contact Us */}
      <section
        id="contact"
        className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
      >
        <h2 className="text-base font-bold text-slate-900">Contact Us</h2>
        <div className="mt-3 grid gap-3 text-xs text-slate-700 sm:grid-cols-2">
          <div className="space-y-1.5">
            <p className="font-bold text-slate-900">BizmaticX Marketing (India)</p>
            <p>
              Official Website:{' '}
              <a
                href="https://bizmaticx.in"
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-indigo-700 underline"
              >
                https://bizmaticx.in
              </a>
            </p>
            <p>
              Portal URL:{' '}
              <a href="https://app.bizmaticx.in" className="font-semibold text-indigo-700 underline">
                https://app.bizmaticx.in
              </a>
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="flex items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 text-indigo-600" />
              <a href="tel:+916307420044" className="font-semibold hover:underline">
                +91 63074 20044
              </a>
              {' / '}
              <a href="tel:+917056156719" className="font-semibold hover:underline">
                +91 70561 56719
              </a>
            </p>
            <p className="flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-indigo-600" />
              <a
                href="mailto:bizmaticxmarketing@gmail.com"
                className="font-semibold text-indigo-700 hover:underline"
              >
                bizmaticxmarketing@gmail.com
              </a>
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
