# Spec: `ads-accounting` (Phase 3 — Module 12)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-billing-payments.md](./SPEC-billing-payments.md), [SPEC-expenses-ledger.md](./SPEC-expenses-ledger.md), [SPEC-dashboards-reports.md](./SPEC-dashboards-reports.md)
Blueprint Sections Covered: 4.8 (Ads & Reporting), 4.9 (Accounting Exports), 10 (Phase 3 Integrations).

---

## 1. Objective
Add **Meta & Google Ads Campaign Reporting** (CSV import + campaign snapshots + optional Meta Marketing API sync connector) and **Owner-Only Tally / Zoho Books Accounting Exports**:
- Store immutable-history campaign snapshots (`spend_paise`, `impressions`, `reach`, `clicks`, `leads_count`, computed `cpl_paise`, `reporting_period_start/end`, `source`, `last_updated_at`).
- Strictly separate **Agency Retainer Fee**, **Client Collections**, **Expense-Ledger Ad Spend**, and **Reported Ad Platform Spend** with an explicit attribution limitation notice.
- Give Clients read-only visibility into their own Meta/Google campaign performance on `/my-reports`.
- Provide Owner-only **Tally / Zoho Books CSV & JSON Accounting Ledger Exports** (`GET /api/reports/accounting-export`) covering Invoices (`Sales`), Collections (`Receipts`), and Expenses/Payouts (`Expenses`) with CSV formula-injection neutralization.

---

## 2. Data Model (`src/db/schema/ads-accounting.ts`)
- **`ad_campaign_snapshots`**: `id`, `client_id` (FK -> `clients.id`), `platform` (`meta_ads | google_ads`), `campaign_name`, `reporting_period_start`, `reporting_period_end`, `spend_paise`, `impressions`, `reach`, `clicks`, `leads_count`, `cpl_paise`, `source` (`csv_import | manual_snapshot | meta_api`), `external_campaign_id`, `notes`, `last_updated_at`, `created_by_user_id`, `created_at`.

---

## 3. API Routes & UI (`src/modules/ads-accounting/`)
- `GET /api/ads/snapshots`, `POST /api/ads/snapshots`
- `POST /api/ads/import-csv` (`multipart/form-data` CSV or JSON CSV text upload)
- `POST /api/ads/sync-meta` (live Meta Marketing API sync when `META_MARKETING_ACCESS_TOKEN` is configured)
- `GET /api/ads/reconciliation` (Agency fee vs payments vs platform spend per client)
- `GET /api/reports/accounting-export` (Owner-only Tally/Zoho Books CSV & JSON ledger export)
- UI Pages: `/admin/ads-reports` + Client `/my-reports` Campaign Performance section

---

## 4. Security & Acceptance Checklist
- [x] Client A reads ONLY Client A ad snapshots on `/my-reports` & `GET /api/ads/snapshots` (`403` for `POST` or Client B access)
- [x] Accounting exports (`/api/reports/accounting-export`) restricted strictly to `super_admin` (`403` for Manager/Employee/Client) and sanitize CSV formula characters (`=`, `+`, `-`, `@`)
- [x] Computed `cpl_paise` matches `Math.round(spend_paise / leads_count)` (or `0` when `leads_count === 0`) and negative metrics/spend are rejected (`422`)
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and Playwright E2E pass
