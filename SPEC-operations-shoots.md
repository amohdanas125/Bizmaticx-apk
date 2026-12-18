# Spec: `operations-shoots` (Phase 2 — Module 8)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-work-storage.md](./SPEC-work-storage.md), [SPEC-clients-packages.md](./SPEC-clients-packages.md)
Blueprint Sections Covered: 3.5 (Planned Shoot Calendar & Client Confirmation), 4.1 (Tasks Due Today, Upcoming Shoots, Team Workload), 4.6 (Tasks, Checklists, Shoot Calendar, Task Templates, Overdue Alerts), 6 (Employee & Admin Operations Navigation), 7 (`tasks`, `shoots` tables), 10 (Phase 2 Operations).

---

## 1. Objective
Upgrade BizmaticX from deliverable-stage tracking into full **routine monthly agency operations** so teams can manage daily tasks, checklists, shoot days, and staff workload without external spreadsheets:
- **Tasks & Checklists (Blueprint 4.6):**
  - Staff & Admins track granular tasks linked to `projects` (and optionally a `work_item`), with `priority` (`low | medium | high | urgent`), `startDate`, `dueDate`, `status` (`todo | in_progress | in_review | blocked | done`), `assignedUserId`, interactive checklist items, and notes.
  - Highlights **Tasks Due Today** (`dueDate === todayIST`) and **Overdue Alerts** (`dueDate < todayIST` and not `done`).
- **Reusable Monthly Task Templates:**
  - Predefined monthly workflow checklists (e.g., *Monthly Reel Production Checklist*, *Monthly Ad Launch Setup*) that Owner/Managers apply with 1 click onto any project (`POST /api/task-templates/:id/apply`).
- **Shoot Calendar & Client Confirmation (Blueprint 4.6):**
  - Schedule client shoots with `shootDate` (`YYYY-MM-DD` IST), `shootTime` (`HH:MM`), `location`, `assignedCrewUserIds`, interactive `shotList`, and status (`scheduled | confirmed | completed | rescheduled | cancelled`).
  - Clients see upcoming shoots for their own account (`ctx.clientId`) on `/my-work` and can click **Confirm Shoot** (`clientConfirmed: true`, `clientConfirmedAt`, `clientConfirmedByUserId`).
- **Employee / Freelancer Workload View:**
  - Owner & Managers see per-staff active task count, overdue count, and scheduled shoots; Employees see only their assigned tasks & shoots (`user_client_assignments` / assigned crew) with zero visibility into unassigned clients or financial data.

---

## 2. Data Model (`src/db/schema/operations-shoots.ts`)

1. **`task_templates`**
   - `id` (UUID PK)
   - `name` (text, not null)
   - `description` (text, nullable)
   - `default_tasks_json` (JSONB array of `{ title, priority, offsetDueDays, checklistLabels[] }`)
   - `active` (boolean, default `true`)
   - `created_by` (UUID FK -> `users.id`)
   - `created_at`, `updated_at` (timestamps)

2. **`tasks`**
   - `id` (UUID PK)
   - `project_id` (UUID FK -> `projects.id`, `onDelete: 'cascade'`, not null)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'cascade'`, not null)
   - `work_item_id` (UUID FK -> `work_items.id`, `onDelete: 'set null'`, nullable)
   - `title` (text, not null)
   - `priority` (enum `task_priority`: `'low' | 'medium' | 'high' | 'urgent'`, default `'medium'`)
   - `status` (enum `task_status`: `'todo' | 'in_progress' | 'in_review' | 'blocked' | 'done'`, default `'todo'`)
   - `start_date` (date `YYYY-MM-DD`, not null)
   - `due_date` (date `YYYY-MM-DD`, not null)
   - `assigned_user_id` (UUID FK -> `users.id`, `onDelete: 'set null'`, nullable)
   - `checklist_json` (JSONB array of `{ id, label, done }`, default `[]`)
   - `notes` (text, nullable)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps)
   - Indexes: `(client_id)`, `(project_id)`, `(assigned_user_id)`, `(due_date)`, `(status)`

3. **`shoots`**
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'cascade'`, not null)
   - `project_id` (UUID FK -> `projects.id`, `onDelete: 'set null'`, nullable)
   - `title` (text, not null)
   - `shoot_date` (date `YYYY-MM-DD`, not null)
   - `shoot_time` (text, not null default `'10:00'`)
   - `location` (text, not null)
   - `crew_user_ids_json` (JSONB `string[]`, default `[]`)
   - `shot_list_json` (JSONB array of `{ id, shot, done }`, default `[]`)
   - `status` (enum `shoot_status`: `'scheduled' | 'confirmed' | 'completed' | 'rescheduled' | 'cancelled'`, default `'scheduled'`)
   - `client_confirmed` (boolean, default `false`)
   - `client_confirmed_at` (timestamp with time zone, nullable)
   - `client_confirmed_by_user_id` (UUID FK -> `users.id`, `onDelete: 'set null'`, nullable)
   - `notes` (text, nullable)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps)
   - Indexes: `(client_id)`, `(shoot_date)`, `(status)`

---

## 3. API Routes & Pages (`src/modules/operations-shoots/`)
- `GET /api/tasks`, `POST /api/tasks`, `PATCH /api/tasks/:id`
- `GET /api/task-templates`, `POST /api/task-templates`, `POST /api/task-templates/:id/apply`
- `GET /api/shoots`, `POST /api/shoots`, `PATCH /api/shoots/:id`, `POST /api/shoots/:id/confirm`
- `GET /api/operations/workload` — Staff workload & overdue metrics (`super_admin` & `admin_manager`)
- UI Pages: `/operations` (Tasks Board, Checklists, Overdue Alerts, Templates, Workload, Shoot Calendar), `/my-work` addition (Upcoming Shoot Calendar + Client Confirm button), `PortalShell` (`Tasks & Shoots`), `/dashboard` cards (`Tasks Due Today`, `Upcoming Shoots`).

---

## 4. Security & Acceptance Criteria
- [ ] Employees view/update only tasks & shoots for assigned clients (or assigned directly) and get `403` on unassigned clients, templates creation, or staff workload summaries
- [ ] Clients see upcoming shoots strictly for `ctx.clientId` and can confirm their shoot (`clientConfirmed` + timestamp + audit log); Client B gets `403` on Client A shoots
- [ ] Applying a task template creates independent tasks in the target project without mutating the template
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` pass

---

## 5. Resolved Decisions (Approved by Owner)
1. **Task Templates Ownership:** Only `super_admin` (Owner) can create/edit reusable `task_templates` (`403 FORBIDDEN` for `admin_manager`, `employee`, `client`). Both `super_admin` and assigned `admin_manager` can apply active templates onto projects (`POST /api/task-templates/:id/apply`).
2. **Client Shoot Confirmation:** Clients see upcoming shoots (Date, IST Time, Location, Shot List) on `/my-work` for their own `ctx.clientId` and can click **Confirm Shoot** (`POST /api/shoots/:id/confirm`), recording identity, timestamp, and immutable audit log.
