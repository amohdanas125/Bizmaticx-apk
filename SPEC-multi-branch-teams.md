# Spec: `multi-branch-teams` (Phase 4 — Module 13)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-identity-access.md](./SPEC-identity-access.md), [SPEC-clients-packages.md](./SPEC-clients-packages.md), [SPEC-crm-leads.md](./SPEC-crm-leads.md)
Blueprint Sections Covered: 10 (Phase 4 Scale — Multi-branch / Multi-team Expansion).

---

## 1. Objective
Enable multi-city **Branches** and functional **Teams/Departments** (`sales`, `video_production`, `design`, `performance_ads`, `accounts`, `operations`):
- Owner (`super_admin`) creates and manages Branches (HQ flag, branch code, city, branch GSTIN) and Teams per Branch, assigning staff, clients, and CRM leads.
- Branch-assigned `admin_manager` users automatically see clients, leads, and branch summaries for **their assigned branch** (plus any explicit `user_client_assignments`), while remaining strictly blocked (`403`) from other branches.
- `employee` staff remain strictly scoped to explicit `user_client_assignments` for client work/support data, even when placed in a branch team directory.

---

## 2. Data Model (`src/db/schema/multi-branch-teams.ts`)
1. **`branches`** (`id`, `name` unique, `code` unique, `city`, `address`, `gstin`, `is_headquarters`, `is_active`, `created_by`, `created_at`, `updated_at`)
2. **`teams`** (`id`, `branch_id`, `name`, `department`, `lead_user_id`, `is_active`, `created_by`, `created_at`, `updated_at`, unique `(branch_id, name)`)
3. **`branch_user_assignments`** (`id`, `branch_id`, `team_id`, `user_id` unique, `assigned_by`, `created_at`)
4. **`branch_client_links`** (`id`, `branch_id`, `client_id` unique, `assigned_by`, `created_at`)
5. **`branch_lead_links`** (`id`, `branch_id`, `lead_id` unique, `assigned_by`, `created_at`)

---

## 3. API Routes & UI (`src/modules/multi-branch-teams/`)
- `GET /api/branches`, `POST /api/branches`, `PATCH /api/branches/:id`
- `GET /api/teams`, `POST /api/teams`, `PATCH /api/teams/:id`
- `POST /api/branches/assignments` (assign user+team, client, or lead to a branch)
- `GET /api/branches/overview` (consolidated & per-branch headcount, active clients, leads, billed & collected INR)
- UI: `/admin/branches` (**Branches & Teams** page, visible to `super_admin` & `admin_manager`)

---

## 4. Security & Acceptance Checklist
- [x] Only `super_admin` creates/updates Branches, Teams, and cross-branch assignments (`403` for Manager/Employee/Client)
- [x] Manager assigned to Branch A gains access to Branch A clients & leads while receiving `403` on Branch B clients & leads
- [x] All mutations record immutable `audit_logs`
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and Playwright E2E pass
