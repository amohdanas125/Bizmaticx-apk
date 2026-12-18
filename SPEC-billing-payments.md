# Spec: `billing-payments` (Module 3)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-identity-access.md](./SPEC-identity-access.md), [SPEC-clients-packages.md](./SPEC-clients-packages.md)
Blueprint Sections Covered: 3.2 (Client Dashboard totals), 3.4 (Payments & Invoices), 4.4 (Payments, Invoices & Receivables), 5 (Finance Rules), 6 (Navigation), 7 (Database Structure), 11 (Security), 12 (Acceptance Checklist), 13 (Launch MVP P0).

---

## 1. Objective
Build the Non-GST invoicing, manual payment ledger, payment proof upload, partial/instalment allocation, aging report, PDF invoice/receipt generation, and Owner-only refund/credit-note approval system for BizmaticX App so that:
- **Owner & Admin/Manager** can generate unique numbered invoices (`BMX-YYYY-NNNN`) from an approved client contract (or ad-hoc line items like extra Meta Ads setups at `₹1,000/setup`), with `0%` Non-GST tax default.
- **Strict Financial Separation (Blueprint Section 5 & 14):**
  - Line items classify `package_fee`, `ad_budget_passthrough` (e.g., `₹5,000` bundled Meta budget in Dominate), `extra_ad_setup`, `add_on`, and `reimbursement` separately so client ad spend and reimbursable costs are never misreported as agency profit.
  - Unpaid invoices are tracked as **Billed / Outstanding**, never **Collection**.
- **Manual Payment Entry + Proof Upload (MVP Decision #3):**
  - Record full or partial/instalment payments (`upi`, `bank_transfer`, `cash`, `card`, `gateway`) allocated to an invoice inside atomic `FOR UPDATE` PostgreSQL transactions, recalculating `paid_paise`, `outstanding_paise`, and `status` (`issued` -> `partially_paid` -> `paid`).
  - Prevent duplicate collections via unique non-null `(mode, reference)` UTR/reference checks.
  - Store payment proof images/PDFs via a shared **Backblaze B2** S3-compatible storage adapter (with `.local-storage/` fallback in dev when B2 keys are not configured), served only via authorized expiring links/streams.
- **Owner-Only Approval Policy (MVP Decision #7):**
  - **Every** invoice created by `admin_manager` (including `0`-discount invoices) enters `pending_owner_approval` until `super_admin` (Owner) approves and issues it. `super_admin` invoices can be issued directly (or saved as `draft`).
  - Credit notes, refunds, adjustments, and cancelling issued invoices require **Owner (`super_admin`) approval**, preserving immutable transaction history (never deleting past invoices/payments).
- **Client Portal ("Payments & Invoices"):**
  - Displays strictly the logged-in client's (`ctx.clientId`) chronological payment ledger, invoices, partial payment progress, outstanding balance, due dates, payment confirmation notifications, and authorized PDF Invoice / Receipt downloads.

---

## 2. Assumptions
1. **Invoice Numbering Format:** Sequential unique numbers per IST calendar year: `BMX-YYYY-0001` (stored via an atomic `invoice_sequences` table).
2. **Payment Proof Storage:** Uses Backblaze B2 (`@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner`) when `B2_*` environment variables are configured, falling back to `.local-storage/` on disk for local dev/testing (max 10 MB; allowlisted `image/jpeg`, `image/png`, `image/webp`, `application/pdf`).
3. **Manager Permissions on Invoices & Payments:**
   - **Every** invoice created by `admin_manager` starts in `pending_owner_approval` until **Owner (`super_admin`)** approves it (`issued`). `admin_manager` can record manual payments with proof against approved/issued invoices of their assigned clients.
   - Invoice cancellations and all **credit notes / refunds / adjustments** require **Owner (`super_admin`) approval**.

---

## 3. Commands
```bash
pnpm dev
pnpm typecheck
pnpm lint
pnpm test
pnpm db:generate
pnpm db:migrate
```

---

## 4. Project Structure (Module Files)
```text
src/
  lib/
    storage.ts                # Shared Backblaze B2 S3-compatible + local dev fallback adapter
  db/
    schema/
      billing-payments.ts     # invoice_sequences, invoices, invoice_line_items, payments, credit_notes_refunds, notifications
  modules/
    billing-payments/
      types.ts                # Invoice, LineItem, Payment, CreditNote, AgingReport, Notification types
      contracts.ts            # Public boundary exported for Modules 4, 5, 6
      calculations.ts         # Pure paise totals, outstanding, aging bucket (IST), status transitions
      pdf.ts                  # Server-side pdf-lib Invoice & Payment Receipt PDF generator
      validators.ts           # Zod schemas for invoices, payments, proofs, credit notes, approvals
      service.ts              # Atomic transactions, sequence generation, partial allocation, Owner approvals, audit logs
  app/
    api/invoices/...          # GET/POST /api/invoices, GET /api/invoices/[id], approval, cancel, PDF
    api/payments/...          # GET/POST /api/payments, proof upload/download, receipt PDF
    api/credit-notes/...      # GET/POST /api/credit-notes, Owner approval
    api/reports/aging/route.ts
    api/client/billing/route.ts # Client-scoped ledger, invoices, summary & notifications
    (portal)/admin/invoices/...
    (portal)/admin/payments/...
    (portal)/my-payments/page.tsx
```

---

## 5. Data Model (`src/db/schema/billing-payments.ts`)

1. **`invoice_sequences`**
   - `prefix_year` (text PK, e.g. `'BMX-2026'`)
   - `last_number` (integer, not null default `0`)

2. **`invoices`**
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'restrict'`, not null)
   - `contract_id` (UUID FK -> `client_contracts.id`, `onDelete: 'set null'`, nullable)
   - `invoice_no` (text, unique, not null)
   - `issue_date` (date `YYYY-MM-DD`, not null)
   - `due_date` (date `YYYY-MM-DD`, not null)
   - `subtotal_paise` (bigint, not null)
   - `discount_paise` (bigint, not null default `0`)
   - `tax_paise` (bigint, not null default `0`)
   - `total_paise` (bigint, not null)
   - `included_ad_budget_paise` (bigint, not null default `0` — ad spend component tracked separately)
   - `paid_paise` (bigint, not null default `0`)
   - `credited_paise` (bigint, not null default `0`)
   - `outstanding_paise` (bigint, not null)
   - `status` (enum: `'draft' | 'pending_owner_approval' | 'issued' | 'partially_paid' | 'paid' | 'cancelled' | 'refunded'`)
   - `notes` (text, nullable)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `approved_by` (UUID FK -> `users.id`, nullable)
   - `approved_at` (timestamp with time zone, nullable)
   - `cancelled_reason` (text, nullable)
   - `cancelled_by` (UUID FK -> `users.id`, nullable)
   - `cancelled_at` (timestamp with time zone, nullable)
   - `created_at`, `updated_at` (timestamps with time zone)

3. **`invoice_line_items`**
   - `id` (UUID PK)
   - `invoice_id` (UUID FK -> `invoices.id`, `onDelete: 'cascade'`, not null)
   - `description` (text, not null)
   - `item_type` (enum: `'package_fee' | 'ad_budget_passthrough' | 'extra_ad_setup' | 'add_on' | 'reimbursement'`, not null default `'package_fee'`)
   - `quantity` (integer, not null default `1`)
   - `unit_price_paise` (bigint, not null)
   - `amount_paise` (bigint, not null)

4. **`payments`**
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'restrict'`, not null)
   - `invoice_id` (UUID FK -> `invoices.id`, `onDelete: 'restrict'`, nullable)
   - `amount_paise` (bigint, not null — strictly `> 0`)
   - `paid_at` (date `YYYY-MM-DD`, not null)
   - `mode` (enum: `'upi' | 'bank_transfer' | 'cash' | 'card' | 'gateway'`, not null)
   - `reference` (text, nullable — normalized trimmed reference/UTR)
   - `proof_storage_key` (text, nullable)
   - `proof_filename` (text, nullable)
   - `proof_mime_type` (text, nullable)
   - `status` (enum: `'recorded' | 'refunded' | 'failed' | 'voided'`, not null default `'recorded'`)
   - `notes` (text, nullable)
   - `recorded_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps with time zone)
   - Unique partial index on `(mode, reference)` where `reference IS NOT NULL AND status <> 'voided'`

5. **`credit_notes_refunds`**
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'restrict'`, not null)
   - `invoice_id` (UUID FK -> `invoices.id`, `onDelete: 'restrict'`, nullable)
   - `payment_id` (UUID FK -> `payments.id`, `onDelete: 'restrict'`, nullable)
   - `entry_type` (enum: `'credit_note' | 'refund' | 'adjustment'`, not null)
   - `amount_paise` (bigint, not null — strictly `> 0`)
   - `reason` (text, not null)
   - `approval_status` (enum: `'pending_owner_approval' | 'approved' | 'rejected'`, not null)
   - `requested_by` (UUID FK -> `users.id`, not null)
   - `approved_by` (UUID FK -> `users.id`, nullable)
   - `approved_at` (timestamp with time zone, nullable)
   - `created_at` (timestamp with time zone, not null default now)

6. **`notifications`** (Blueprint Section 7 shared table)
   - `id` (UUID PK)
   - `user_id` (UUID FK -> `users.id`, `onDelete: 'cascade'`, not null)
   - `type` (text, not null, e.g. `'payment_confirmed'`, `'invoice_issued'`)
   - `title` (text, not null)
   - `body` (text, not null)
   - `read_at` (timestamp with time zone, nullable)
   - `created_at` (timestamp with time zone, not null default now)

---

## 6. Boundary Interfaces (`src/modules/billing-payments/contracts.ts`)

```typescript
export interface BillingSummaryMetrics {
  billedPaise: number;
  collectedPaise: number;
  outstandingPaise: number;
  adBudgetIncludedPaise: number;
  reimbursableBilledPaise: number;
  refundedPaise: number;
}

export interface BillingPaymentsBoundary {
  getBillingSummary(ctx: AuthContext, range?: { fromDate?: string; toDate?: string }): Promise<BillingSummaryMetrics>;
  getClientBillingOverview(ctx: AuthContext, clientId: string): Promise<ClientBillingOverview>;
}
```

### API Endpoints (Module 3)
- `GET /api/invoices` & `POST /api/invoices` — Scoped by client assignments (`super_admin` all; `admin_manager` assigned clients; `client` uses `/api/client/billing`). Auto-generates unique `invoice_no`. `super_admin` may issue directly (or save as `draft`); `admin_manager` invoices always enter `pending_owner_approval` until Owner approves.
- `GET /api/invoices/:id` — Detailed invoice + line items + allocated payments + credit notes.
- `POST /api/invoices/:id/approval` — **Owner-only** approves/rejects discounted invoice (`pending_owner_approval` -> `issued` or `cancelled`).
- `POST /api/invoices/:id/cancel` — **Owner-only** cancels an invoice with reason (fails if active recorded payments exist without refund/credit note first) and logs audit event.
- `GET /api/invoices/:id/pdf` — Generates Non-GST Invoice PDF (`pdf-lib`) after `assertClientAccess` (accessible to Owner, assigned Manager, and owning Client).
- `GET /api/payments` & `POST /api/payments` — Records manual payment with proof key, checks duplicate UTR/reference (`409`), atomically updates invoice `paid_paise` / `outstanding_paise` / `status`, notifies linked client users, and writes `audit_logs`.
- `POST /api/payments/proof-upload` & `GET /api/payments/:id/proof` — Secure proof upload (max 10 MB, MIME allowlisted) & authorized signed/streamed download.
- `GET /api/payments/:id/receipt` — Generates official Payment Receipt PDF (`pdf-lib`) after `assertClientAccess`.
- `GET /api/credit-notes` & `POST /api/credit-notes` & `POST /api/credit-notes/:id/approval` — Create & Owner-approve/reject credit notes, refunds, and adjustments without deleting historical invoices/payments.
- `GET /api/reports/aging` — Receivables aging summary (`not_due`, `1_30`, `31_60`, `60_plus` days in IST).
- `GET /api/client/billing` & `POST /api/client/notifications/read` — Client-scoped invoices, payments, outstanding total, and payment notifications (strictly derived from `ctx.clientId`).

---

## 7. Security & Accounting Integrity Rules
- **Row-Level Isolation:** `assertClientAccess` checked on every invoice, payment, proof download, PDF, and credit note endpoint; Client Portal derives `clientId` strictly from `ctx.clientId`.
- **Atomic Partial Payments:** Invoice balance updates lock the invoice row (`SELECT ... FOR UPDATE`) inside `db.transaction` and reject overpayments (`422`) or payments against `cancelled`/`draft`/`pending_owner_approval` invoices.
- **Duplicate Reference Protection:** Non-null `(mode, reference)` unique index prevents duplicate UTR/payment entries (`409 CONFLICT`).
- **Immutable Audit History:** Every invoice create/approve/cancel, payment record, and credit note/refund decision appends `audit_logs` with `before_json` / `after_json`.
- **Upload Safety:** Enforce 10 MB cap, verify MIME/magic bytes on uploaded proof files, and never expose public unauthenticated bucket URLs.

---

## 8. Success Criteria
- [ ] Client A cannot view Client B's invoices, payment ledger, proof files, or PDFs (`403 FORBIDDEN`)
- [ ] Partial payments update `paid_paise`, `outstanding_paise`, and `status` (`issued` -> `partially_paid` -> `paid`) accurately without floating-point drift
- [ ] Duplicate `(mode, reference)` UTR fails with `409 CONFLICT` and creates no duplicate collection
- [ ] Discounted invoice by Manager stays `pending_owner_approval` until Owner approves; credit notes, refunds, and cancellations strictly require Owner approval
- [ ] `Ignite` / `Elevate` extra Meta Ads setups (`₹1,000/setup`) and `Dominate` bundled `₹5,000` Meta Ad Budget are cleanly itemized and separated in billing summaries
- [ ] Receivables aging report buckets overdue invoices accurately in `Asia/Kolkata` (IST)
- [ ] PDF Invoice and Receipt downloads render valid PDFs cleanly
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` pass cleanly

---

## 9. Confirmed Decisions (Resolved)
1. **Invoice Number Prefix:** Confirmed default **`BMX-YYYY-0001`** (e.g., `BMX-2026-0001`).
2. **Manager Invoice Approval:** Every invoice created by `admin_manager` waits in `pending_owner_approval` until approved by `super_admin` (Owner).
