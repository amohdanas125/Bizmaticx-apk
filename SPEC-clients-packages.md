# Spec: `clients-packages` (Module 2)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-identity-access.md](./SPEC-identity-access.md)
Blueprint Sections Covered: 3.2 (Client Dashboard package view), 3.3 (My Package & Services), 4.2 (Client Management), 4.3 (Packages & Contracts), 6 (Navigation), 7 (Database Structure), 12 (Acceptance Checklist), 13 (Launch MVP P0).

---

## 1. Objective
Build the Client directory, reusable Package templates, versioned Client Contracts, quantity-based Deliverables tracking, and Client package/renewal/add-on request workflow for BizmaticX App so that:
- **Owner & authorized Admin/Managers** can create and manage Client profiles (`Prospect`, `Active`, `On Hold`, `Completed`, `Inactive`) and assign Managers/Employees to specific clients (`user_client_assignments`).
- **Owner & Admin** can define reusable **Package Templates** (`packages`) with deliverables, platforms, ad management fee, exclusions, and payment schedules.
- Assigning a package (or custom package) to a client creates a **versioned `client_contracts` snapshot** — editing a package template later never silently alters existing client contracts.
- **Owner-only Approval Policy** is strictly enforced:
  - **Every** new contract assignment or edit/renewal/pause/closure proposed by `admin_manager` (even at standard template pricing) enters `pending_owner_approval` until `super_admin` (Owner) approves.
  - Reusable Package Templates (`packages`) can **only** be created, edited, or deactivated by `super_admin` (Owner). `admin_manager` can read active templates when proposing client contracts.
  - `super_admin` actions approve immediately.
- **Client Portal** shows only the logged-in client's own active/expiring/expired/paused package, agreed fee vs discount (`0%` Non-GST default), deliverables (`used / remaining` only where `quantity` is defined), contract details, and lets the client submit renewal/add-on/change requests.
- Module 1 `UsersManager` integrates with the live Clients directory instead of manual UUID entry.

---

## 2. Assumptions
1. **Currency & Precision:** All monetary values in PostgreSQL are stored as integer **paise** (`1 INR = 100 paise`, e.g., `₹25,000` = `2500000`) to avoid floating-point rounding bugs.
2. **Agency Timezone for Package Expiry:** Contract start/end/renewal dates use `date` (`YYYY-MM-DD`) evaluated in **`Asia/Kolkata` (IST)** (`Expiring Soon` = within `7` days of `end_date`; `Expired` = IST date `> end_date`).
3. **Manager Contract Proposals & Template Ownership (Confirmed by Owner):**
   - Reusable Package Templates (`packages`) are created/edited/deactivated **only** by `super_admin` (Owner). `admin_manager` has read-only access to active templates.
   - **Every** contract creation or edit proposed by `admin_manager` requires **Owner (`super_admin`) approval** (`pending_owner_approval`) before becoming active.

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
      clients-packages.ts     # clients, packages, client_contracts, deliverables, contract_change_requests
  modules/
    clients-packages/
      types.ts                # Client, PackageTemplate, ClientContract, Deliverable, ContractRequest types
      contracts.ts            # Boundary interface exported for Modules 3, 4, 5, 6
      lifecycle.ts            # Pure IST date status computation (Active/Expiring Soon/Expired/Paused/Closed)
      validators.ts           # Zod schemas for clients, packages, contracts, deliverables, requests
      service.ts              # Transactional CRUD, contract snapshots, Owner approvals, audit logging
  app/
    api/clients/...           # GET/POST /api/clients, GET/PATCH /api/clients/[id], assignments
    api/packages/...          # GET/POST /api/packages, PATCH /api/packages/[id]
    api/contracts/...         # GET/POST /api/contracts, PATCH, approve/reject, deliverables usage, requests
    api/client/package/route.ts # Client-scoped My Package & Requests API (uses ctx.clientId only)
    (portal)/admin/clients/...  # Clients list, create/edit, client detail + assign package + create login
    (portal)/admin/packages/... # Package template builder + approvals queue
    (portal)/my-package/page.tsx # Client portal "My Package & Services" view
```

---

## 5. Data Model (`src/db/schema/clients-packages.ts`)

1. **`clients`**
   - `id` (UUID PK)
   - `business_name` (text, not null)
   - `contact_name` (text, not null)
   - `phone` (text, not null)
   - `email` (text, nullable)
   - `billing_address` (text, nullable)
   - `gstin` (text, nullable — optional for future GST registration)
   - `status` (enum: `'prospect' | 'active' | 'on_hold' | 'completed' | 'inactive'`, default `'active'`)
   - `owner_user_id` (UUID FK -> `users.id`, nullable — assigned account manager)
   - `notes` (text, nullable)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps with time zone)

2. **`packages`** (reusable templates)
   - `id` (UUID PK)
   - `name` (text, not null)
   - `description` (text, nullable)
   - `duration_days` (integer, not null)
   - `template_price_paise` (integer, not null)
   - `ad_management_fee_paise` (integer, not null default `0`)
   - `included_ad_budget_paise` (bigint, not null default `0` — ad spend budget bundled inside the package, e.g., ₹5,000 in Dominate, kept separate from agency service profit)
   - `platforms_json` (jsonb `string[]`, not null default `[]`)
   - `default_deliverables_json` (jsonb `{ serviceName: string; quantity: number | null; period: 'monthly' | 'weekly' | 'total' | 'one_time' }[]`, not null default `[]`)
   - `exclusions` (text, nullable)
   - `payment_schedule` (text, nullable)
   - `version` (integer, not null default `1`)
   - `active` (boolean, not null default `true`)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps with time zone)

3. **`client_contracts`** (versioned immutable snapshots per client assignment)
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, not null)
   - `package_id` (UUID FK -> `packages.id`, nullable — null for fully custom contracts)
   - `package_version` (integer, nullable)
   - `package_name` (text, not null — snapshot)
   - `agreed_price_paise` (integer, not null)
   - `discount_paise` (integer, not null default `0`)
   - `net_price_paise` (integer, not null — server-computed `agreed_price_paise - discount_paise`)
   - `ad_management_fee_paise` (integer, not null default `0`)
   - `included_ad_budget_paise` (bigint, not null default `0`)
   - `duration_days` (integer, not null)
   - `start_date` (date string `YYYY-MM-DD`, not null)
   - `end_date` (date string `YYYY-MM-DD`, not null)
   - `renewal_date` (date string `YYYY-MM-DD`, nullable)
   - `platforms_json` (jsonb `string[]`, not null default `[]`)
   - `exclusions` (text, nullable)
   - `payment_schedule` (text, nullable)
   - `agreement_file_key` (text, nullable — B2 object key or URL linked in Module 5)
   - `version` (integer, not null default `1`)
   - `lifecycle_status` (enum: `'active' | 'paused' | 'closed'`, not null default `'active'`)
   - `approval_status` (enum: `'approved' | 'pending_owner_approval' | 'rejected'`, not null)
   - `pending_patch_json` (jsonb, nullable — proposed price/discount/lifecycle edit awaiting Owner approval without mutating active terms)
   - `status_reason` (text, nullable — reason for pause/upgrade/downgrade/close)
   - `approved_by` (UUID FK -> `users.id`, nullable)
   - `approved_at` (timestamp with time zone, nullable)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps with time zone)

4. **`deliverables`**
   - `id` (UUID PK)
   - `contract_id` (UUID FK -> `client_contracts.id`, onDelete `'cascade'`, not null)
   - `client_id` (UUID FK -> `clients.id`, not null)
   - `service_name` (text, not null)
   - `quantity` (integer, nullable — `null` for non-quantified services like Ad Management)
   - `period` (enum: `'monthly' | 'weekly' | 'total' | 'one_time'`, not null default `'monthly'`)
   - `usage_count` (integer, not null default `0`)
   - `created_at`, `updated_at` (timestamps with time zone)

5. **`contract_requests`** (Client add-on / change / renewal requests)
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, not null)
   - `contract_id` (UUID FK -> `client_contracts.id`, not null)
   - `requested_by_user_id` (UUID FK -> `users.id`, not null)
   - `request_type` (enum: `'renewal' | 'upgrade' | 'add_on' | 'change'`, not null)
   - `details` (text, not null)
   - `status` (enum: `'open' | 'approved' | 'rejected' | 'completed'`, not null default `'open'`)
   - `reviewed_by` (UUID FK -> `users.id`, nullable)
   - `reviewed_at` (timestamp with time zone, nullable)
   - `review_notes` (text, nullable)
   - `created_at`, `updated_at` (timestamps with time zone)

> **Cross-table link with Module 1:** Add foreign key / integrity checks between `users.client_id`, `user_client_assignments.client_id` and `clients.id` (handled cleanly in migration + service).

---

## 6. Boundary Interfaces (`src/modules/clients-packages/contracts.ts`)

```typescript
export interface ClientsPackagesBoundary {
  getClientSummary(ctx: AuthContext, clientId: string): Promise<ClientRecord>;
  listAssignedClientIds(userId: string): Promise<string[]>;
  getContractById(ctx: AuthContext, contractId: string): Promise<ContractWithDeliverables>;
  getActiveContractForClient(ctx: AuthContext, clientId: string): Promise<ContractWithDeliverables | null>;
}
```

### API Endpoints (Module 2)
- `GET /api/clients` — Lists clients scoped by role (`super_admin`: all; `admin_manager` / `employee`: assigned clients only; `client`: `403` — clients use `/api/client/package`). Supports search & status filter + pagination.
- `POST /api/clients` — `super_admin` or `admin_manager` creates client (auto-assigns creator if `admin_manager`).
- `GET /api/clients/:id` & `PATCH /api/clients/:id` — Role & assignment scoped (`assertClientAccess`).
- `POST /api/clients/:id/assignments` & `DELETE /api/clients/:id/assignments/:userId` — `super_admin` (or assigned `admin_manager` for employees) assigns/unassigns team members.
- `GET /api/packages` & `POST /api/packages` & `PATCH /api/packages/:id` — `GET` available to `super_admin` and `admin_manager`; `POST` and `PATCH` strictly **Owner-only (`requireOwnerApproval`)**.
- `GET /api/contracts` — Scoped list (with `pendingApprovalOnly` filter for Owner queue).
- `POST /api/contracts` — Assigns package/custom contract to client, snapshots template + deliverables. If `ctx.role === 'super_admin'`, activates immediately (`approval_status = 'approved'`); if `ctx.role === 'admin_manager'`, **always** starts in `approval_status = 'pending_owner_approval'`.
- `PATCH /api/contracts/:id` — Proposes upgrade/downgrade/pause/close/discount/price edit. `super_admin` applies immediately (`version += 1`); `admin_manager` stores `pending_patch_json` + `approval_status = 'pending_owner_approval'` without mutating active terms.
- `POST /api/contracts/:id/approval` — **Owner-only (`requireOwnerApproval`)** approves or rejects pending contract or pending edit (`{ decision: 'approve' | 'reject', reason? }`).
- `PATCH /api/deliverables/:id/usage` — `super_admin` / assigned `admin_manager` / assigned `employee` increments/updates delivered `usage_count` (cannot be negative; logs audit event).
- `GET /api/client/package` & `POST /api/client/package/requests` — Strictly `client` role (derived from `ctx.clientId` only; never trusts body `clientId`). Returns active/latest contract, computed IST expiry status, deliverables used/remaining (only where `quantity !== null`), and requests history.
- `PATCH /api/contracts/requests/:id` — **Owner-only** reviews/resolves client add-on/renewal/change requests.

---

## 7. Security & Isolation Guarantees
- Every client/contract/deliverable endpoint runs `assertClientAccess(ctx, clientId, assignedClientIds)`.
- Client portal routes derive `clientId` strictly from `ctx.clientId` (never from URL/query/body).
- Package template edits increment `packages.version` and **never** overwrite existing `client_contracts`.
- `discount_paise` cannot be negative or exceed `agreed_price_paise` (`net_price_paise >= 0`).
- Every client create/edit, assignment, template edit, contract assign/edit, Owner approval/rejection, and deliverable usage update appends an immutable `audit_logs` entry.

---

## 8. Success Criteria
- [ ] Client A cannot fetch Client B's contracts, deliverables, or requests (`403 FORBIDDEN`)
- [ ] Employees only see assigned clients and cannot modify pricing/discounts (`403`)
- [ ] Updating a package template leaves existing `client_contracts` prices and deliverables unchanged
- [ ] Manager-proposed discount (`> 0`) or contract price/status edit stays `pending_owner_approval` without altering live contract terms until `super_admin` approves
- [ ] Computed IST package statuses (`Active`, `Expiring Soon`, `Expired`, `Paused`, `Closed`) handle boundary dates accurately in `Asia/Kolkata`
- [ ] Deliverables display `used / remaining` only when `quantity` is defined (`null` quantities show as ongoing/unlimited)
- [ ] `UsersManager` links Client login accounts cleanly to real `clients` records
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` (unit + PGlite PostgreSQL tests), and `pnpm build` pass cleanly

---

## 9. Confirmed Decisions (Resolved)
1. **Manager Contract Proposals:** Every contract created or edited by `admin_manager` starts/waits in `pending_owner_approval` until approved by `super_admin` (Owner).
2. **Package Templates:** Only `super_admin` (Owner) can create, edit, or deactivate reusable package templates.
