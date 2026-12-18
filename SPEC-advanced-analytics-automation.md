# Spec: `advanced-analytics-automation` (Phase 4 — Module 15)

Capability Map Index: [CAPABILITY-MAP.md](./SPEC-advanced-analytics-automation.md)
Depends On: [SPEC-dashboards-reports.md](./SPEC-dashboards-reports.md), [SPEC-messaging-automation.md](./SPEC-messaging-automation.md), [SPEC-multi-branch-teams.md](./SPEC-multi-branch-teams.md)
Blueprint Sections Covered: 10 (Phase 4 Scale — Advanced Analytics & Workflow Automation).

---

## 1. Objective
Deliver **Executive Multi-Month Analytics** and a **Configurable Automation Rules Engine** (`/admin/analytics`):
- **Executive Trends & Forecasting:**
  - 6-month IST revenue/collection/overhead trend (`billedPaise`, `collectedPaise`, `expensesPaidPaise`, `operatingProfitPaise`)
  - Active MRR & Next-30-Days Contract Renewal Forecast (`Ignite | Elevate | Dominate`)
  - Lead Funnel Conversion Rate (`%`), Open Pipeline Value & Source Breakdown
  - Delivery SLA Metrics (Task completion %, Overdue task ratio, Client Shoot confirmation %)
  - Branch Performance Leaderboard (consolidated for Owner; branch-scoped for Branch Managers)
- **Automation Rules Engine (`automation_rules`):**
  - Owner-managed rules (`invoice_overdue_digest`, `package_expiry_alert`, `lead_stale_followup`, `task_overdue_digest`) with configurable `days_threshold` and action mode (`in_app_notification` or `reminder_draft_and_notification`).
  - Executing `/api/automation/run` evaluates active triggers and emits role-scoped `notifications` + optional `reminder_dispatches` drafts with duplicate suppression and audit logs.

---

## 2. Data Model (`src/db/schema/advanced-analytics.ts`)
- **`automation_rules`**: `id`, `name` unique, `rule_type`, `days_threshold`, `action_mode`, `is_active`, `last_run_at`, `last_run_summary_json`, `created_by`, `created_at`, `updated_at`.

---

## 3. API Routes & UI (`src/modules/advanced-analytics/`)
- `GET /api/analytics/executive?months=6`
- `GET /api/automation/rules`, `POST /api/automation/rules`, `PATCH /api/automation/rules/:id`, `POST /api/automation/run`
- UI Page: `/admin/analytics` (**Executive Analytics & Automation**)

---

## 4. Security & Acceptance Checklist
- [x] Branch-assigned Managers receive scoped Executive Analytics (excluding company-wide salaries & other branches' data); Employee & Client blocked (`403`)
- [x] Only `super_admin` creates/edits `automation_rules` (`403` for non-Owner)
- [x] Automation engine triggers idempotent notifications & draft reminders without double-spamming on repeat runs
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and Playwright E2E pass
