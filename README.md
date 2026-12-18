# BizmaticX Agency Management System (Phases 1–4 Complete)

Centralized Digital Marketing Agency Management portal built with Next.js (App Router, TypeScript), Tailwind CSS, Drizzle ORM + NeonDB (PostgreSQL), `pdf-lib`, and Backblaze B2 S3-compatible private storage (`.local-storage/` dev fallback).

## Modules Implemented
1. **Identity & Access ([SPEC-identity-access.md](./SPEC-identity-access.md)):** Admin-created User ID + temporary password (forced reset on first login), `.env.local` seeded Owner account, TOTP MFA (`AES-256-GCM`), 4-role RBAC (`super_admin`, `admin_manager`, `employee`, `client`), database-enforced client isolation, and immutable `audit_logs`.
2. **Clients & Packages ([SPEC-clients-packages.md](./SPEC-clients-packages.md)):** Client CRM records, `Ignite`, `Elevate`, and `Dominate` reusable templates (Owner-only edits), immutable contract snapshots, deliverables usage tracking, and strict Owner approval on Manager contracts/edits/discounts.
3. **Billing & Payments ([SPEC-billing-payments.md](./SPEC-billing-payments.md)):** Non-GST sequential invoices (`BMX-YYYY-NNNN`), `pdf-lib` Invoice & Payment Receipt PDFs, manual payment entry + proof uploads, partial allocation, duplicate reference prevention, and Owner-only refunds/credit notes/cancellations.
4. **Expenses Ledger ([SPEC-expenses-ledger.md](./SPEC-expenses-ledger.md)):** 11 expense categories, `company_overhead` vs `client_reimbursable` vs `client_included_ad_spend` separation, recurring schedules, receipt uploads, Manager-submitted freelancer/general expenses, and strict Owner-only `salaries` access & payment approval.
5. **Work Progress & Backblaze B2 Storage ([SPEC-work-storage.md](./SPEC-work-storage.md)):** Projects & 9-stage deliverables (`brief_received` to `published`), draft/in-progress client visibility, revision tracking + timestamped client approval, Owner/Manager-only uploads (`500 MB` video via B2 direct presigned PUT / `50 MB` assets & local fallback), and `300s` expiring signed download URLs.
6. **Dashboards & Financial Reports ([SPEC-dashboards-reports.md](./SPEC-dashboards-reports.md)):** Date-range P&L on **Received (Cash) Basis**, Cash Flow view (`Inflow` vs `Outflow`), Receivables Aging, Client-Wise Contribution table, Owner-only CSV (formula-neutralized) & PDF exports (`/admin/reports`), and Client Monthly Summary + PDF (`/my-reports`).
7. **CRM & Lead Pipeline ([SPEC-crm-leads.md](./SPEC-crm-leads.md)):** Lead tracking (`new` to `won`/`lost`), manager-scoped visibility, immutable contact notes/follow-up timeline, stale/due follow-up alerts, and 1-click conversion into active `clients`.
8. **Tasks, Shoots & Workload ([SPEC-operations-shoots.md](./SPEC-operations-shoots.md)):** Daily task checklists (`todo | in_progress | blocked | done`), Owner-managed reusable task templates (`task_templates`), crew workload summary, shoot calendar (`/operations`), and Client **Confirm Shoot** flow (`/my-work`).
9. **Support Desk & Unified Notifications ([SPEC-support-notifications.md](./SPEC-support-notifications.md)):** Client-to-agency support tickets with 10 MB verified screenshot/PDF attachments (`/support`, `/my-support`), internal staff notes hidden from clients, role-scoped alerts, and the in-app **Notification Bell Drawer** (`/api/notifications`).
10. **Payment Gateway ([SPEC-payment-gateway.md](./SPEC-payment-gateway.md)):** Razorpay checkout orders & Payment Links with local signed **Sandbox Test Mode** fallback (`/my-payments` Pay Online + `/admin/payments`), raw-body `HMAC-SHA256` webhook signature verification (`/api/payments/gateway/webhook`), and idempotent duplicate-event prevention.
11. **Messaging & Reminder Automation ([SPEC-messaging-automation.md](./SPEC-messaging-automation.md)):** Owner-managed reusable WhatsApp & Email templates, automated draft scanner (unpaid invoices, expiring packages, unconfirmed shoots, deliverable reviews), and an **Admin Review-Before-Send Queue** (`/admin/reminders`) supporting Resend Email + WhatsApp Cloud API / `wa.me` links.
12. **Ads Performance & Accounting Exports ([SPEC-ads-accounting.md](./SPEC-ads-accounting.md)):** Meta & Google Ads CSV imports, campaign snapshots (`Spend`, `Impressions`, `Reach`, `Clicks`, `Leads`, computed `CPL`, attribution disclaimer), Agency Fee vs Actual Ad Spend reconciliation (`/admin/ads-reports` & Client `/my-reports`), and Owner-only Tally/Zoho Books CSV + JSON Accounting Exports (`/api/reports/accounting-export`).
13. **Multi-Branch & Multi-Team Expansion ([SPEC-multi-branch-teams.md](./SPEC-multi-branch-teams.md)):** Agency branches (city, code, GSTIN, HQ flag), functional department teams (`/admin/branches`), branch-scoped Manager access to assigned branches, and consolidated per-branch revenue metrics.
14. **Client Self-Service Onboarding ([SPEC-client-onboarding.md](./SPEC-client-onboarding.md)):** Admin-issued cryptographic single-use onboarding links (`/admin/onboarding` → `/onboard/[token]`) where clients complete brand briefs, GSTIN, package preferences, and personal portal credentials without public self-signup.
15. **Executive Analytics & Workflow Automation ([SPEC-advanced-analytics-automation.md](./SPEC-advanced-analytics-automation.md)):** 6-month revenue/cash trend, CRM funnel conversion rate, delivery/shoot SLA %, renewal forecast, branch leaderboard, and configurable automation digests (`/admin/analytics`, `/api/automation/run`).

## Local & NeonDB Setup

1. Install dependencies:
   ```bash
   pnpm install --ignore-scripts
   ```
2. Copy `.env.example` to `.env.local` and configure:
   - `DATABASE_URL` — your NeonDB PostgreSQL connection string (`?sslmode=require`)
   - `AUTH_SECRET` — 32+ random characters (e.g. `openssl rand -hex 32`)
   - `MFA_ENCRYPTION_KEY` — exactly 64 hex chars (32 bytes, e.g. `openssl rand -hex 32`)
   - `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` — initial Owner account used by `pnpm db:seed`
   - Optional Backblaze B2 (`B2_ENDPOINT`, `B2_REGION`, `B2_BUCKET`, `B2_KEY_ID`, `B2_APPLICATION_KEY`) for direct presigned uploads/downloads; omit locally to use `.local-storage/` fallback.
   - Optional Phase 3 Integrations: Razorpay (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`), Email/WhatsApp (`RESEND_API_KEY`, `WHATSAPP_CLOUD_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`), Meta Marketing API (`META_MARKETING_ACCESS_TOKEN`).
3. Apply Drizzle migrations (`drizzle/0000_*` through `drizzle/0014_*`) and seed Owner + default packages (`Ignite`, `Elevate`, `Dominate`) + starter message templates & automation rules:
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```
4. For Backblaze B2 browser direct uploads in production, configure a bucket CORS rule allowing `PUT` from your `NEXT_PUBLIC_APP_URL` origin.
5. Start the development server:
   ```bash
   pnpm dev
   ```

## Quality Checks
```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm test:e2e
pnpm audit --prod
```
