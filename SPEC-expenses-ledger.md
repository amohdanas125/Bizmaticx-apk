# Spec: `expenses-ledger` (Module 4)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-identity-access.md](./SPEC-identity-access.md), [SPEC-clients-packages.md](./SPEC-clients-packages.md)
Blueprint Sections Covered: 4.5 (Company Expenses & Vendor Payments), 4.7 (Salary/Payout Visibility), 5 (Finance Rules), 6 (Navigation), 7 (Database Structure), 11 (Security), 12 (Acceptance Checklist), 13 (Launch MVP P0).

---

## 1. Objective
Build the Company Expenses, Vendor Payouts, Recurring Expense Scheduling, Receipt Upload, and Expense Approval workflow for BizmaticX App so that:
- **Agency expenses are tracked across all 11 Blueprint categories:** `salaries`, `freelancers`, `camera_shoot`, `travel`, `software`, `rent`, `internet`, `equipment`, `advertising`, `taxes`, `other`.
- **Strict Accounting Separation (Blueprint Section 4.5, 5 & 14):**
  - Every expense classifies its `expense_scope`:
    - `company_overhead` — Agency's own operating cost (reduces agency operating profit).
    - `client_reimbursable` — Reimbursable cost paid on a client's behalf (requires `client_id`, separated from company overhead).
    - `client_included_ad_spend` — Actual Meta/Google ad spend funded out of a bundled package like Dominate's `₹5,000` budget (requires `client_id`, tracked separately from agency overhead and agency revenue).
- **Approval Workflow (`Draft` -> `Submitted` -> `Approved` -> `Paid` / `Rejected`):**
  - Only **`super_admin` (Owner)** can approve, reject, or mark an expense as `Paid` (`requireOwnerApproval`), matching MVP Decision #7.
  - Recurring monthly/quarterly/yearly expenses (e.g. rent, salaries, software subscriptions) store `is_recurring`, `recurrence_interval`, and `next_due_date`, and generate new period entries into `Submitted` state for explicit Owner approval (never silently auto-paid).
- **Receipt Storage & Payout Privacy:**
  - Receipt images/PDFs upload via the shared Backblaze B2 / `.local-storage/` adapter (`src/lib/storage.ts`, 10 MB limit, magic-byte validated).
  - Staff `salaries` payout records are strictly restricted to **Owner (`super_admin`)** (`admin_manager` cannot view or submit `salaries`). `admin_manager` may submit `freelancers` and other operational expenses for Owner approval. `client` and `employee` roles are strictly blocked from viewing company expenses (`403`).

---

## 2. Assumptions
1. **Owner-Only Finance Sensitivity (Blueprint Section 4.7):** `salaries` expenses are visible and editable **only** by `super_admin` (Owner). `admin_manager` can draft/submit `freelancers` and non-salary expenses (for Owner approval), while `salaries` remain strictly hidden from Managers.
2. **Employee Reimbursement Claims:** In Phase 1 MVP (`P0`), expense entry is available to `super_admin` and `admin_manager` (employees submit receipts via manager/owner until Phase 2 operations).
3. **Cash-Basis Profit Impact:** Only expenses in `paid` status (or `approved` / `paid` clearly separated in summaries) count as cash paid out on the Received Cash Basis summary.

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
  db/
    schema/
      expenses-ledger.ts      # expenses table + enums
  modules/
    expenses-ledger/
      types.ts                # ExpenseCategory, ExpenseScope, ExpenseApprovalStatus, ExpenseRecord
      contracts.ts            # Public boundary interface exported for Module 6 (dashboards-reports)
      validators.ts           # Zod schemas for expense create/edit, approval transitions, recurring generation
      service.ts              # Transactional CRUD, Owner approval workflow, category/scope summaries, audit logs
  app/
    api/expenses/...          # GET/POST /api/expenses, GET/PATCH /api/expenses/[id], submit, approval, recurring, receipt-upload/download
    (portal)/admin/expenses/page.tsx
```

---

## 5. Data Model (`src/db/schema/expenses-ledger.ts`)

1. **`expenses`**
   - `id` (UUID PK)
   - `category` (enum: `'salaries' | 'freelancers' | 'camera_shoot' | 'travel' | 'software' | 'rent' | 'internet' | 'equipment' | 'advertising' | 'taxes' | 'other'`)
   - `expense_scope` (enum: `'company_overhead' | 'client_reimbursable' | 'client_included_ad_spend'`, default `'company_overhead'`)
   - `amount_paise` (bigint, not null — strictly `> 0`)
   - `expense_date` (date `YYYY-MM-DD`, not null)
   - `paid_to` (text, not null — vendor/payee/staff name)
   - `mode` (enum `payment_mode` reused: `'upi' | 'bank_transfer' | 'cash' | 'card' | 'gateway'`)
   - `reference` (text, nullable)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'restrict'`, nullable — required when `expense_scope !== 'company_overhead'`)
   - `contract_id` (UUID FK -> `client_contracts.id`, `onDelete: 'set null'`, nullable)
   - `project_tag` (text, nullable)
   - `notes` (text, nullable)
   - `receipt_storage_key` (text, nullable)
   - `receipt_filename` (text, nullable)
   - `receipt_mime_type` (text, nullable)
   - `is_recurring` (boolean, not null default `false`)
   - `recurrence_interval` (enum: `'monthly' | 'quarterly' | 'yearly'`, nullable)
   - `next_due_date` (date `YYYY-MM-DD`, nullable)
   - `approval_status` (enum: `'draft' | 'submitted' | 'approved' | 'paid' | 'rejected'`, not null)
   - `rejection_reason` (text, nullable)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `submitted_at` (timestamp with time zone, nullable)
   - `approved_by` (UUID FK -> `users.id`, nullable)
   - `approved_at` (timestamp with time zone, nullable)
   - `paid_by` (UUID FK -> `users.id`, nullable)
   - `paid_at` (date `YYYY-MM-DD`, nullable)
   - `created_at`, `updated_at` (timestamps with time zone)

---

## 6. Boundary Interfaces (`src/modules/expenses-ledger/contracts.ts`)

```typescript
export interface ExpenseSummaryMetrics {
  overheadPaidPaise: number;
  overheadApprovedPendingPayPaise: number;
  clientReimbursablePaidPaise: number;
  clientIncludedAdSpendPaidPaise: number;
  byCategoryPaise: Record<ExpenseCategory, number>;
}

export interface ExpensesLedgerBoundary {
  getExpenseSummary(
    ctx: AuthContext,
    range?: { fromDate?: string; toDate?: string },
  ): Promise<ExpenseSummaryMetrics>;
}
```

### API Endpoints (Module 4)
- `GET /api/expenses` — Lists expenses with category, scope, status, client, and date-range filters (`super_admin` sees all; `admin_manager` sees non-`salaries` expenses they created or for assigned clients; `employee` & `client` get `403`).
- `POST /api/expenses` — Creates expense (`super_admin` can save as `draft`, `submitted`, `approved`, or `paid`; `admin_manager` saves as `draft` or `submitted` only, and cannot create `salaries`).
- `PATCH /api/expenses/:id` — Edits `draft` or `rejected` expense (`super_admin` or creator `admin_manager`).
- `POST /api/expenses/:id/submit` — Transitions `draft` -> `submitted`.
- `POST /api/expenses/:id/approval` — **Owner-only (`requireOwnerApproval`)** transitions `submitted`/`approved` -> `approved`, `paid` (with optional `paidAt` / `reference`), or `rejected` (with reason).
- `POST /api/expenses/:id/generate-next` — **Owner-only** creates next recurring period expense from a recurring expense template into `submitted` state and advances `next_due_date` on the source template.
- `POST /api/expenses/receipt-upload` & `GET /api/expenses/:id/receipt` — Authorized upload (10 MB, magic-byte verified) and signed/streamed download.

---

## 7. Security & Accounting Integrity Rules
- **Role Isolation:** `client` and `employee` roles receive `403 FORBIDDEN` on all `/api/expenses*` endpoints and `/admin/expenses`.
- **Salary Privacy:** `salaries` expenses are hidden from `admin_manager` queries and blocked on create/update/receipt download unless `ctx.role === 'super_admin'`. `admin_manager` may create/submit `freelancers` and non-salary operational expenses.
- **Scope Validation:** Creating a `client_reimbursable` or `client_included_ad_spend` expense without a valid `clientId` returns `422 VALIDATION_ERROR`.
- **Immutable Financial History:** Paid/approved expenses are never deleted; errors are corrected via explicit status/audit entries. Every state change appends `audit_logs`.

---

## 8. Success Criteria
- [ ] Clients and Employees cannot view or access company expenses or receipts (`403 FORBIDDEN`)
- [ ] `admin_manager` cannot view, create, or approve `salaries` expenses (`403`), can submit `freelancers` for Owner approval, and cannot self-approve any expense (`403`)
- [ ] `company_overhead`, `client_reimbursable`, and `client_included_ad_spend` totals are strictly separated in `getExpenseSummary`
- [ ] Recurring expense generation creates next-cycle entry in `submitted` status and updates `next_due_date` cleanly without auto-paying
- [ ] Receipt upload validates MIME & magic bytes (`10 MB` max) and restricts download to authorized roles
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` pass cleanly

---

## 9. Confirmed Decisions (Resolved)
1. **Salary & Freelancer Visibility:** `salaries` remain strictly **Owner (`super_admin`) only**; `admin_manager` is allowed to draft/submit `freelancers` payouts for Owner approval.
2. **Employee Claims:** Only `super_admin` (Owner) and `admin_manager` enter expenses in Phase 1 (`employee` and `client` roles have no expense access).
