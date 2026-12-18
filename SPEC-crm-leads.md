# Spec: `crm-leads` (Phase 2 — Module 7)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-identity-access.md](./SPEC-identity-access.md), [SPEC-clients-packages.md](./SPEC-clients-packages.md)
Blueprint Sections Covered: 4.1 (New Leads & Follow-ups), 4.2 (Client & CRM Management), 6 (Admin CRM Navigation), 7 (`leads` structure), 8 (Workflow 1: Lead received -> Won -> create client account), 10 (Phase 2 Operations).

---

## 1. Objective
Build the **BizmaticX Leads & CRM Pipeline** so Owner & Managers can track incoming agency inquiries, follow-ups, call/meeting notes, and convert **`Won`** leads directly into live `clients` records in one click without re-typing details:
- **Pipeline Stages (Blueprint 4.2):**
  `new` -> `contacted` -> `meeting` -> `proposal_sent` -> `negotiation` -> `won` -> `lost`
- **Follow-up Alerts & Lead Sources:** Track `source` (e.g., `Instagram`, `Meta Ad`, `Referral`, `Website`, `Cold Outreach`), `followUpAt` date/time, `estimatedBudgetPaise`, assigned owner, and chronological activity/call notes (`lead_activities`).
- **One-Click `Won` -> Client Conversion:** Atomically creates a row in `clients` (`status: 'active'` or `'prospect'`), binds `convertedClientId` & `convertedAt`, prevents duplicate conversion (`409 CONFLICT`), and appends immutable `audit_logs` (`lead.converted`).

---

## 2. Assumptions
1. **Least-Privilege Roles:** `employee` and `client` have **zero access** (`403 FORBIDDEN`) to CRM leads, deal budgets, and conversion endpoints.
2. **Duplicate Lead Prevention Notice:** Same phone/business can have historical lost leads, so we allow creating new leads freely, while one lead can only convert once (`convertedClientId IS NULL` check).
3. **Follow-Up Due Highlighting:** Leads with open stages (`new`..`negotiation`) and `followUpAt` <= today (IST) surface as **Follow-ups Due Today / Overdue** on `/admin/leads` and `/dashboard`.

---

## 3. Data Model (`src/db/schema/crm-leads.ts`)

1. **`leads`**
   - `id` (UUID PK)
   - `business_name` (text, not null)
   - `contact_name` (text, not null)
   - `phone` (text, not null)
   - `email` (text, nullable)
   - `source` (text, not null default `'Manual'`)
   - `stage` (enum `lead_stage`: `'new' | 'contacted' | 'meeting' | 'proposal_sent' | 'negotiation' | 'won' | 'lost'`, default `'new'`)
   - `follow_up_date` (date `YYYY-MM-DD`, nullable)
   - `estimated_value_paise` (bigint `{ mode: 'number' }`, not null default `0`)
   - `notes` (text, nullable)
   - `lost_reason` (text, nullable)
   - `assigned_to_user_id` (UUID FK -> `users.id`, `onDelete: 'set null'`, nullable)
   - `converted_client_id` (UUID FK -> `clients.id`, `onDelete: 'set null'`, nullable)
   - `converted_at` (timestamp with time zone, nullable)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps with time zone)
   - Indexes: `(stage)`, `(follow_up_date)`, `(assigned_to_user_id)`

2. **`lead_activities`**
   - `id` (UUID PK)
   - `lead_id` (UUID FK -> `leads.id`, `onDelete: 'cascade'`, not null)
   - `author_user_id` (UUID FK -> `users.id`, not null)
   - `activity_type` (enum `lead_activity_type`: `'note' | 'call' | 'meeting' | 'stage_change' | 'converted'`, default `'note'`)
   - `body` (text, not null)
   - `created_at` (timestamp with time zone, not null default now)
   - Index: `(lead_id)`

---

## 4. Boundary Interfaces & API Endpoints (`src/modules/crm-leads/`)
- `GET /api/leads` — Filter by `stage`, `search`, `dueOnly`. `super_admin` sees all agency leads; `admin_manager` sees only leads assigned to or created by them.
- `POST /api/leads` — Create new lead (`super_admin`, `admin_manager`).
- `PATCH /api/leads/:id` — Update stage, follow-up date, notes, lost reason, or assignee (`super_admin` / scoped `admin_manager`; only `super_admin` can re-assign to other users), logging `stage_change` activity + `audit_logs`.
- `GET /api/leads/:id/activities` & `POST /api/leads/:id/activities` — Log call/meeting/follow-up notes.
- `POST /api/leads/:id/convert` — `super_admin` or scoped `admin_manager` marks lead `won` (if not already) and creates `clients` row atomically (auto-assigning the lead owner/converter in `user_client_assignments` when non-owner); returns `{ lead, client }`.
- UI: `/admin/leads` (`LeadsManager.tsx`), `PortalShell.tsx` (`Leads / CRM`), `AuditLogsViewer.tsx` (`lead`), and `/dashboard` KPI card (`Leads & Follow-ups`).

---

## 5. Security & Acceptance Criteria
- [ ] `employee` and `client` receive `403 FORBIDDEN` on `/api/leads*` and redirect away from `/admin/leads`
- [ ] Unassigned manager scoping enforced cleanly
- [ ] Converting a `Won` lead atomically creates a linked `clients` row (`convertedClientId` set) and blocks duplicate re-conversion (`409 CONFLICT`)
- [ ] Converting requires no duplicate re-entry and preserves full stage/conversion history in `lead_activities` & `audit_logs`
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and Playwright E2E pass

---

## 6. Resolved Decisions (Approved by Owner)
1. **Manager Lead Visibility:** `admin_manager` sees **only leads assigned to (`assignedToUserId`) or created by (`createdBy`) them**; `super_admin` sees all agency leads.
2. **Convert-to-Client Permission:** Both `super_admin` and the lead's scoped `admin_manager` can click **Convert to Client** on a scoped lead (auto-assigning staff access in `user_client_assignments`), while all contracts, discounts, and invoices created for that client still require strict Owner approval.
