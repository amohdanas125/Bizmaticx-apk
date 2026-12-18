# Spec: `dashboards-reports` (Module 6 — Final Phase 1 MVP Module)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-billing-payments.md](./SPEC-billing-payments.md), [SPEC-expenses-ledger.md](./SPEC-expenses-ledger.md), [SPEC-work-storage.md](./SPEC-work-storage.md)
Blueprint Sections Covered: 3.2 (Client Dashboard), 3.6 (Monthly Report), 4.1 (Main Dashboard), 4.9 (Profitability, Cash Flow & Exports), 5 (Finance Rules), 12 (Acceptance Checklist), 13 (Launch MVP P0 Revenue/Collection/Expense Summary).

---

## 1. Objective
Build the **Agency P&L, Cash-Flow, Client Profitability, Monthly Client Reports, and CSV/PDF Export** module for BizmaticX App so that:
- **Owner & Managers (`/admin/reports`):**
  - Can filter agency performance across any custom date range (`fromDate`..`toDate`, defaulting to current IST month `YYYY-MM-DD`).
  - See all key financial figures **strictly separated** with explicit accounting basis labels (`Received (Cash) Basis`):
    1. `Total Billed (Invoiced)`
    2. `Net Collected (Cash In)` (`Collected - Cash Refunds`)
    3. `Outstanding Receivables` (with Aging `Not Due`, `1-30`, `31-60`, `60+` days overdue)
    4. `Bundled Client Ad Spend Paid` (e.g., `Dominate` package `₹5,000` Meta Ad budget)
    5. `Client Reimbursable Costs Paid`
    6. `Company Overhead Paid` (with 11-category breakdown — keeping `salaries` strictly hidden/redacted from `admin_manager` per Module 4 privacy rule)
    7. `Estimated Operating Profit (Received Basis)` = `Net Collected - Bundled Ad Spend Paid - Company Overhead Paid`
  - See a dedicated **Cash-Flow Summary** (`Total Cash Received` vs `Total Cash Paid Out`, including overhead, payouts, reimbursables, ad spend, and refunds) clearly distinguished from Profit.
  - See **Client-Wise Revenue, Collection, Costs & Work Delivery** per client.
  - Export sanitized **CSV** (with CSV formula-injection protection) and **PDF** (`pdf-lib`, ASCII `INR` format) summary reports with immutable `audit_logs`.
- **Clients (`/my-reports`):**
  - View a month-by-month (`YYYY-MM`) summary of their own package, deliverables progress/published count, billing/payment summary, and download a clean **Client Monthly Summary PDF**.

---

## 2. Assumptions & Existing Schema Reuse
1. **No New Database Tables Required:** All aggregations query existing PostgreSQL tables via Modules 1–5 boundaries (`clients`, `client_contracts`, `invoices`, `payments`, `credit_notes_refunds`, `expenses`, `projects`, `work_items`).
2. **Role & Row-Level Privacy:**
   - `super_admin` sees agency-wide totals including `salaries` and all clients.
   - `admin_manager` sees only assigned clients, and `salaries` expenses remain excluded/masked (`0` / hidden row) everywhere in APIs, reports, and exports.
   - `employee` & `client` get `403 FORBIDDEN` on agency finance reports and exports.
   - `client` sees strictly `ctx.clientId` monthly report metrics & PDF via `/my-reports`.
3. **Meta/Google Ad Campaign Snapshots (Blueprint 4.8):** Automated Meta/Google Ads metrics imports and full campaign metric snapshots remain Phase 2/3 per Blueprint Section 13 (`Ad Spend` included in `Dominate` contracts continues to track accurately via `included_ad_budget_paise` + `client_included_ad_spend` expenses).

---

## 3. Commands
```bash
pnpm dev
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

---

## 4. Project Structure (Module Files)
```text
src/
  modules/
    dashboards-reports/
      types.ts          # AgencyFinancialReport, CashFlowSummary, ClientProfitabilityRow, ClientMonthlyReport
      contracts.ts      # DashboardsReportsBoundary interface
      calculations.ts   # Pure period calculations, profit/cashflow separation, CSV formula-safe escaping
      pdf.ts            # Agency P&L / Monthly Summary PDF + Client Monthly Report PDF (pdf-lib)
      validators.ts     # Zod date-range, YYYY-MM month, and export format schemas
      service.ts        # Scoped report aggregation, salary privacy enforcement, audit logging
  app/
    api/reports/
      financial/route.ts      # GET /api/reports/financial?fromDate&toDate
      clients/route.ts        # GET /api/reports/clients?fromDate&toDate
      export/route.ts         # GET /api/reports/export?format=csv|pdf&fromDate&toDate
    api/client/reports/
      route.ts                # GET /api/client/reports?month=YYYY-MM
      pdf/route.ts            # GET /api/client/reports/pdf?month=YYYY-MM
    (portal)/admin/reports/page.tsx   # Owner & Manager P&L, Cash Flow, Client Breakdown & Exports
    (portal)/my-reports/page.tsx      # Client Monthly Report & PDF Download
```

---

## 5. Boundary Interfaces & Calculations (`src/modules/dashboards-reports/`)

1. **Financial & Cash-Flow Report (`getAgencyFinancialReport(db, ctx, range)`):**
   - Computes:
     - Invoicing & Cash Collections in `[fromDate, toDate]` (`billing-payments` summary + aging as of `toDate` / today IST)
     - Expenses in `[fromDate, toDate]` (`expenses-ledger` summary, respecting `salaries` Owner-only mask)
     - Cash-Flow view:
       - `cashInflowPaise` = `collectedPaise`
       - `cashOutflowPaise` = `overheadPaidPaise + clientReimbursablePaidPaise + clientIncludedAdSpendPaidPaise + refundedPaise`
       - `netCashFlowPaise` = `cashInflowPaise - cashOutflowPaise`
     - Operating Profit (Received Basis): `computeOperatingProfitReceivedBasis(...)`
2. **Client-Wise Breakdown (`getClientProfitabilityReport(db, ctx, range)`):**
   - Aggregates per scoped client (`client_id`): active package name, total billed, collected, refunded, outstanding, client-linked direct costs (`freelancers`/production/reimbursable), bundled ad spend paid, net contribution (`collected - refunded - directCosts - adSpendPaid`), plus active/delivered work counts in range.
3. **Client Monthly Report (`getClientMonthlyReport(db, ctx, monthIso)`):**
   - Strictly `client` role (`ctx.clientId` only); summarizes package status, deliverable quota usage, work items created/in-progress/approved/delivered in `YYYY-MM`, invoices billed, and cash payments in `YYYY-MM`.
4. **CSV & PDF Exports:**
   - CSV formula neutralization: prefix leading `=`, `+`, `-`, `@`, `\t`, `\r` with `'`.
   - PDF export using `pdf-lib` with ASCII `INR` helper.
   - Audit log appended on every export (`report.exported`).

---

## 6. Security & Access Rules
- **Tenant Isolation:** `client` monthly report & PDF enforce `ctx.clientId` only (`client` A cannot request `client` B metrics).
- **Salary Privacy:** `admin_manager` reports exclude `salaries` rows at query level and never reveal owner salary figures in totals or CSV/PDF exports.
- **Export Access:** Agency financial CSV and PDF exports (`/api/reports/export`) are restricted to `super_admin` (Owner-only). Managers (`admin_manager`) view scoped non-salary reports on screen, and Clients (`client`) download their own monthly summary PDF on `/my-reports`.
- **CSV Injection Protection:** Every cell serialized to CSV escapes quotes (`""`) and neutralizes leading formula trigger characters.

---

## 7. Success Criteria
- [ ] Monthly/range P&L matches exact `Received (Cash) Basis` formula and selected IST date range
- [ ] Cash-flow (`cashInflowPaise` vs `cashOutflowPaise`) never conflates `collected` with `profit`
- [ ] Client-wise profitability & manager reports enforce `admin_manager` assigned-client scoping and keep `salaries` hidden from `admin_manager`
- [ ] `employee` & `client` receive `403` on `/api/reports/*` (and `admin_manager` receives `403` on Owner-only `/api/reports/export`)
- [ ] Client monthly report & PDF strictly return `ctx.clientId` data only
- [ ] CSV exports neutralize `=CMD()`, `+SUM()`, `-1`, `@` formula payloads
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` pass cleanly

---

## 8. Resolved Decisions (Approved by Owner)
1. **Manager Report Scope:** `admin_manager` views only assigned clients and non-salary overhead on `/admin/reports` (`salaries` strictly excluded everywhere); only `super_admin` sees agency-wide P&L including salaries.
2. **CSV / PDF Exports Access:** Bulk CSV and PDF agency financial exports (`/api/reports/export`) are restricted to `super_admin` (Owner-only); Clients download their own Monthly Summary PDF on `/my-reports`.
