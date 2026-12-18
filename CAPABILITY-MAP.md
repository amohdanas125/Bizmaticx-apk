# Capability Map: BizmaticX Agency Management System (Phase 1 MVP)

Source Blueprint: `BizmaticX_App_Development_Blueprint.docx` (Version 1.0, 5 December 2026)

## Locked Product & Architecture Decisions

| Decision | Confirmed Choice |
|---|---|
| Launch Format | Responsive Web App + PWA first; Android/iOS native apps in Phase 4 |
| User Roles | 4 roles: `super_admin` (Owner), `admin_manager` (Admin/Manager), `employee` (Employee/Freelancer), `client` (Client) |
| MVP Payments | Manual payment entry (UPI, bank transfer, cash, card) + proof upload + partial allocation; online gateway in Phase 3 |
| Tax / GST | Non-GST invoices by default (`0%` tax, no GSTIN required); configurable later in Settings |
| Large File Storage | Backblaze B2 (S3-compatible private bucket with signed, expiring upload/download URLs) + local dev adapter fallback |
| Client Work Visibility | Clients see both in-progress/draft stages and final deliverables |
| Approval Policy | Only `super_admin` (Owner) approves discounts, refunds/credit notes, expenses, and contract/package edits |
| Primary Stack | Next.js (App Router, TypeScript) + Tailwind CSS + NeonDB (PostgreSQL) via Drizzle ORM |
| Accounting Basis Default | Received (Cash) Basis for operating profit; dashboard also shows Total Billed (Invoiced), Collected, Outstanding, Expenses, and Ad Spend separately with explicit basis labels |

---

## Module Table & Dependency Graph

| Module ID | Spec File | Responsibility | Depends On |
|---|---|---|---|
| `identity-access` | `SPEC-identity-access.md` | Authentication (`.env`-seeded Owner + Admin password + TOTP MFA; Admin-created User ID & temporary password for Clients & Employees with forced first-login password change), 4-role RBAC, server/DB-level client data isolation, session management, immutable `audit_logs` | — |
| `clients-packages` | `SPEC-clients-packages.md` | Client records & statuses, reusable package templates, versioned `client_contracts`, deliverables quantity tracking, Owner-only approval for package/discount changes | `identity-access` |
| `billing-payments` | `SPEC-billing-payments.md` | Non-GST invoices (unique sequence, line items, discounts), Invoice/Receipt PDF generation, manual payment entry + proof upload, partial instalments, Owner-only refund/credit-note approvals, outstanding calculations | `clients-packages` |
| `expenses-ledger` | `SPEC-expenses-ledger.md` | Company expenses (11 categories, recurring schedule flags, receipt upload), reimbursable client costs vs company overhead separation, Owner approval workflow (`Draft` -> `Submitted` -> `Approved` -> `Paid` -> `Rejected`) | `identity-access`, `clients-packages` |
| `work-storage` | `SPEC-work-storage.md` | Project & deliverable work-item status (`Brief Received` -> `Published` with draft/in-progress visibility), Backblaze B2 presigned uploads & expiring downloads, organized folders (`Brand Assets`, `Reels`, `Creatives`, `Reports`, `Invoices`, `Agreements`) | `clients-packages` |
| `dashboards-reports` | `SPEC-dashboards-reports.md` | Owner/Admin financial summary (billed, collected, outstanding, expenses, operating profit with accounting basis label), Client package/payment dashboard, Employee limited view, CSV/PDF exports | `billing-payments`, `expenses-ledger`, `work-storage` |

**Build Order (Phase 1 MVP — Complete):**
`identity-access` -> `clients-packages` -> (`billing-payments`, `expenses-ledger`, `work-storage`) -> `dashboards-reports`

---

## Phase 2 Modules (`Operations` — Blueprint Sections 3.6, 4.1, 4.2, 4.6, 10)

| Module ID | Spec File | Responsibility | Depends On |
|---|---|---|---|
| `crm-leads` | `SPEC-crm-leads.md` | Lead pipeline (`New -> Contacted -> Meeting -> Proposal Sent -> Negotiation -> Won -> Lost`), source, follow-up alerts, activity notes, one-click `Won` -> `clients` conversion without re-entering data | `identity-access`, `clients-packages` |
| `operations-shoots` | `SPEC-operations-shoots.md` | Task checklists (`todo..done`), reusable monthly task templates, overdue alerts, employee workload view, and Shoot Calendar (time, location, crew, shot list, client confirmation) | `work-storage` |
| `support-notifications` | `SPEC-support-notifications.md` | Client Support Tickets (category, priority, attachments, staff/client replies), internal vs client notes, and unified In-App Notifications bell/panel for dues, expiry, reviews, shoots & tickets | `clients-packages`, `billing-payments`, `operations-shoots` |

**Phase 2 Build Order:**
`crm-leads` -> `operations-shoots` -> `support-notifications`

---

## Phase 3 Modules (`Integrations` — Blueprint Sections 4.4, 4.8, 4.9, 9, 10)

| Module ID | Spec File | Responsibility | Depends On |
|---|---|---|---|
| `payment-gateway` | `SPEC-payment-gateway.md` | Razorpay / Sandbox checkout orders, client `/my-payments` Pay Online flow, HMAC-SHA256 webhook signature verification, idempotent duplicate-webhook guard, and automatic invoice allocation + PDF receipt flow | `billing-payments` |
| `messaging-automation` | `SPEC-messaging-automation.md` | Admin-managed WhatsApp/Email reminder templates, rule-based draft generation (due invoices, expiring packages, unconfirmed shoots, deliverable reviews), review-before-send queue, Resend/SMTP + Meta Cloud API / `wa.me` adapters | `billing-payments`, `clients-packages`, `operations-shoots` |
| `ads-accounting` | `SPEC-ads-accounting.md` | Client-isolated Meta & Google Ads CSV imports + campaign snapshots (`spend`, `impressions`, `reach`, `clicks`, `leads`, `CPL`), attribution disclaimer, agency vs actual ad-spend reconciliation, and Owner-only Tally / Zoho Books CSV + JSON accounting ledger exports | `billing-payments`, `expenses-ledger`, `dashboards-reports` |

**Phase 3 Build Order:**
`payment-gateway` -> `messaging-automation` -> `ads-accounting`

---

## Phase 4 Modules (`Scale` — Blueprint Section 10)

| Module ID | Spec File | Responsibility | Depends On |
|---|---|---|---|
| `multi-branch-teams` | `SPEC-multi-branch-teams.md` | Branches (offices/GSTIN), functional Teams/Departments, staff/client/lead branch assignments, branch-scoped Manager access, and branch revenue/collection breakdown | `identity-access`, `clients-packages`, `crm-leads` |
| `client-onboarding` | `SPEC-client-onboarding.md` | Invite-only tokenized Client Self-Service Onboarding (`/onboard/[token]`): brand brief, billing/GSTIN details, password setup, and starter package preference without admin duplicate entry | `clients-packages`, `crm-leads`, `multi-branch-teams` |
| `advanced-analytics-automation` | `SPEC-advanced-analytics-automation.md` | 6-month Executive Analytics (Cash/P&L trends, Renewal/MRR forecast, Lead Funnel conversion, Delivery SLA %), configurable Automation Rules Engine (`/api/automation/run`), and `/admin/analytics` console | `dashboards-reports`, `messaging-automation`, `multi-branch-teams` |

**Phase 4 Build Order:**
`multi-branch-teams` -> `client-onboarding` -> `advanced-analytics-automation`

---

## Shared Technical Foundation

### Stack
- **Frontend & PWA:** Next.js (App Router, TypeScript), React, Tailwind CSS, Web App Manifest + Service Worker
- **API & Validation:** Next.js Route Handlers + Server Actions, `zod` schema validation at all boundaries
- **Database:** NeonDB (PostgreSQL) via `drizzle-orm` + `@neondatabase/serverless` / `pg` + `drizzle-kit` migrations
- **Storage:** Backblaze B2 via `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (abstracted behind `StorageProvider`)
- **PDF Generation:** `pdf-lib` (server-side Invoice/Receipt PDFs)
- **Testing:** `vitest` + `@electric-sql/pglite` (real PostgreSQL dialect in-memory integration tests) + Playwright (E2E acceptance checks)

### Standard Commands
```bash
pnpm dev          # Start local Next.js dev server
pnpm build        # Production build
pnpm typecheck    # npx tsc --noEmit
pnpm lint         # ESLint check
pnpm test         # Vitest unit + PGlite PostgreSQL integration tests
pnpm test:e2e     # Playwright end-to-end tests
pnpm db:generate  # Generate Drizzle SQL migrations
pnpm db:migrate   # Apply Drizzle migrations to DATABASE_URL
```

### Target Project Structure
```text
src/
  app/                    # Next.js App Router pages, layouts, PWA manifest, API routes
  modules/
    identity-access/      # Module 1: auth, RBAC, client isolation, audit logs
    clients-packages/     # Module 2: clients, packages, contracts, deliverables
    billing-payments/     # Module 3: invoices, payments, credit notes, PDF receipts
    expenses-ledger/      # Module 4: expenses, approvals, reimbursable separation
    work-storage/         # Module 5: work progress, B2 file presigning, folders
    dashboards-reports/   # Module 6: role dashboards, financial summaries, exports
    crm-leads/            # Module 7: CRM pipeline, follow-ups, client conversion
    operations-shoots/    # Module 8: tasks, templates, workload, shoot calendar
    support-notifications/# Module 9: support tickets, internal notes, bell drawer
    payment-gateway/      # Module 10: Razorpay/sandbox gateway & webhook sync
    messaging-automation/ # Module 11: WhatsApp/Email templates & reminder queue
    ads-accounting/       # Module 12: Meta/Google Ads snapshots & CA/Tally exports
    multi-branch-teams/   # Module 13: branches, teams & branch scoping
    client-onboarding/    # Module 14: tokenized client self-service onboarding
    advanced-analytics/   # Module 15: executive trends, SLA & automation rules
  db/
    index.ts              # NeonDB / PGlite connection & transaction helper
    schema/               # Drizzle PostgreSQL schema files per module
  lib/
    api-error.ts          # Standardized APIError formatting & HTTP status mapping
    env.ts                # Zod-validated environment configuration
tests/
  unit/                   # Pure business logic & validation tests
  integration/            # PGlite PostgreSQL DB + API handler isolation/finance tests
e2e/                      # Playwright acceptance workflows
drizzle/                  # Versioned SQL migrations
```

### Shared API Error Contract
Every API error returns:
```json
{
  "error": {
    "code": "FORBIDDEN",
    "message": "You do not have permission to access this resource",
    "details": null
  }
}
```
Status mapping: `400` Bad Request, `401` Unauthenticated, `403` Forbidden, `404` Not Found, `409` Conflict, `422` Validation Error, `429` Rate Limited, `500` Internal Server Error (never leaks stack traces).

### Global Boundaries
- **Always:** Validate external inputs with `zod` at API boundaries; parameterize all SQL via Drizzle; enforce role & `client_id` ownership on server/DB; append immutable `audit_logs` on finance/permission/contract mutations; run `pnpm typecheck`, `pnpm lint`, `pnpm test` before declaring a slice done.
- **Ask First:** Changing PostgreSQL schema after approval, adding new external SaaS integrations, loosening auth/rate-limit rules.
- **Never:** Commit `.env*` or secrets; store session tokens in `localStorage`; expose one client's data to another; allow public client self-signup; delete historical financial records.
