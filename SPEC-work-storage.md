# Spec: `work-storage` (Module 5)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-identity-access.md](./SPEC-identity-access.md), [SPEC-clients-packages.md](./SPEC-clients-packages.md)
Blueprint Sections Covered: 3.5 (Work Progress & Content), 3.6 (Files & Folders), 4.6 (Projects & Basic Work Status), 6 (Employee & Client Navigation), 7 (Database Structure: `projects`, `files`), 11 (Security: signed/expiring links, file limits), 12 (Acceptance Checklist), 13 (Launch MVP P1).

---

## 1. Objective
Build the **Backblaze B2 file storage**, **organized client folders**, and **Work Progress & Content Approval** module for BizmaticX App so that:
- **Projects & Work Items (Blueprint Section 3.5 & 4.6):**
  - Owner & Managers can create client projects (optionally linked to a `client_contracts` contract) and track individual deliverables (Reels, Posters, Stories, Shoots, Ad Creatives) through the 9 Blueprint stages:
    `brief_received` -> `shoot_planned` -> `shot` -> `editing` -> `review` -> `changes` -> `approved` -> `delivered` -> `published`.
  - Assigned **Employees / Freelancers** can view only their assigned clients' projects/work items, update work status stages, add notes, and view/download deliverables. Only **Owner (`super_admin`) & Admin/Manager (`admin_manager`)** can upload files in Phase 1.
- **Client Visibility, Feedback & Approval (MVP Decision #6):**
  - Clients see **in-progress / draft stages** as well as final deliverables (`client_visible` items; optional `internal_only` flag available to staff for raw internal scratch files).
  - Clients can view planned shoot/review/publish dates, preview/download linked files, submit **revision comments** (incrementing `revision_count` and moving stage to `changes`), or click **Approve** (recording `approved_by_user_id` and `approved_at` timestamp + audit log).
- **Large Video & Asset Storage via Backblaze B2 (MVP Decision #5):**
  - Supports **6 organized folders** per client: `brand_assets`, `reels`, `creatives`, `reports`, `invoices`, `agreements`.
  - Uses direct-to-Backblaze-B2 **presigned PUT upload URLs** (`300s` TTL) so large shoot videos bypass Next.js server payload limits, with a `.local-storage/` fallback for local dev/testing when `B2_*` env vars are absent.
  - Enforces strict file size caps, MIME allowlists, and **signed/expiring download links** (`300s` TTL) gated by `assertClientAccess` (`client_id` ownership).

---

## 2. Assumptions
1. **Upload Size & Allowed File Types:**
   - Videos (`video/mp4`, `video/quicktime`, `video/webm`): up to **500 MB** via Backblaze B2 presigned direct upload (or up to **50 MB** in `.local-storage/` dev fallback).
   - Images, PDFs, & Brand Asset archives (`image/jpeg`, `image/png`, `image/webp`, `application/pdf`, `application/zip`): up to **50 MB**.
2. **Backblaze B2 Bucket CORS:** When deploying with real Backblaze B2 for direct browser PUT uploads, the B2 bucket CORS rule must permit `PUT` from the app origin (`NEXT_PUBLIC_APP_URL`); local dev without B2 keys uses the authenticated `/api/files/local-upload` endpoint automatically.
3. **Deliverable Count Sync:** When a work item linked to a contract `deliverable_id` moves to `delivered` or `published`, staff can still update `usage_count` cleanly (kept explicit so drafts/revisions do not overcount contract quota).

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
      work-storage.ts         # projects, work_items, work_comments, files
  modules/
    work-storage/
      types.ts                # Project, WorkItem, WorkStage, WorkComment, ClientFile, FileFolder
      contracts.ts            # Boundary interface for Module 6 (dashboards-reports)
      validators.ts           # Zod schemas + MIME/size allowlist checks + safe https preview URL check
      service.ts              # Scoped project/work CRUD, stage transitions, comments/approvals, B2 presigned file lifecycle
  app/
    api/projects/...          # GET/POST /api/projects, PATCH /api/projects/[id]
    api/work-items/...        # GET/POST /api/work-items, PATCH stage/assign, comments, client approve/revise
    api/files/...             # GET /api/files, presign-upload, complete, local-upload, GET [id]/download
    api/client/work/route.ts  # Client-scoped projects, work items, comments & files (ctx.clientId only)
    (portal)/work/page.tsx    # Staff & Admin Work Studio + File Uploads
    (portal)/files/page.tsx   # Admin/Staff organized Client File Vault
    (portal)/my-work/page.tsx # Client Portal Work Progress, Content Calendar, Files & Approvals
```

---

## 5. Data Model (`src/db/schema/work-storage.ts`)

1. **`projects`**
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'restrict'`, not null)
   - `contract_id` (UUID FK -> `client_contracts.id`, `onDelete: 'set null'`, nullable)
   - `name` (text, not null)
   - `description` (text, nullable)
   - `start_date` (date `YYYY-MM-DD`, not null)
   - `due_date` (date `YYYY-MM-DD`, nullable)
   - `status` (enum: `'active' | 'on_hold' | 'completed' | 'archived'`, default `'active'`)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps with time zone)

2. **`work_items`**
   - `id` (UUID PK)
   - `project_id` (UUID FK -> `projects.id`, `onDelete: 'cascade'`, not null)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'cascade'`, not null)
   - `deliverable_id` (UUID FK -> `deliverables.id`, `onDelete: 'set null'`, nullable)
   - `title` (text, not null)
   - `platform` (text, nullable)
   - `content_type` (enum: `'reel' | 'poster' | 'story' | 'shoot' | 'ad_creative' | 'other'`, default `'reel'`)
   - `stage` (enum: `'brief_received' | 'shoot_planned' | 'shot' | 'editing' | 'review' | 'changes' | 'approved' | 'delivered' | 'published'`, default `'brief_received'`)
   - `planned_shoot_date` (date `YYYY-MM-DD`, nullable)
   - `draft_review_date` (date `YYYY-MM-DD`, nullable)
   - `due_date` (date `YYYY-MM-DD`, nullable)
   - `publish_date` (date `YYYY-MM-DD`, nullable)
   - `assigned_user_id` (UUID FK -> `users.id`, `onDelete: 'set null'`, nullable)
   - `revision_count` (integer, not null default `0`)
   - `approved_by_user_id` (UUID FK -> `users.id`, `onDelete: 'set null'`, nullable)
   - `approved_at` (timestamp with time zone, nullable)
   - `external_preview_url` (text, nullable — validated `https://` URL only)
   - `created_by` (UUID FK -> `users.id`, not null)
   - `created_at`, `updated_at` (timestamps with time zone)

3. **`work_comments`**
   - `id` (UUID PK)
   - `work_item_id` (UUID FK -> `work_items.id`, `onDelete: 'cascade'`, not null)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'cascade'`, not null)
   - `author_user_id` (UUID FK -> `users.id`, not null)
   - `comment_type` (enum: `'note' | 'revision_request' | 'approval'`, default `'note'`)
   - `body` (text, not null)
   - `created_at` (timestamp with time zone, not null default now)

4. **`files`**
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'cascade'`, not null)
   - `project_id` (UUID FK -> `projects.id`, `onDelete: 'set null'`, nullable)
   - `work_item_id` (UUID FK -> `work_items.id`, `onDelete: 'set null'`, nullable)
   - `folder` (enum: `'brand_assets' | 'reels' | 'creatives' | 'reports' | 'invoices' | 'agreements'`, not null)
   - `filename` (text, not null)
   - `mime_type` (text, not null)
   - `size_bytes` (bigint, not null)
   - `storage_key` (text, not null, unique)
   - `visibility` (enum: `'client_visible' | 'internal_only'`, not null default `'client_visible'`)
   - `uploaded_by` (UUID FK -> `users.id`, not null)
   - `created_at` (timestamp with time zone, not null default now)

---

## 6. Boundary Interfaces (`src/modules/work-storage/contracts.ts`)

```typescript
export interface WorkSummaryMetrics {
  activeProjectsCount: number;
  pendingClientReviewCount: number;
  inProgressWorkItemsCount: number;
  deliveredThisMonthCount: number;
}

export interface WorkStorageBoundary {
  getWorkSummary(ctx: AuthContext): Promise<WorkSummaryMetrics>;
}
```

### API Endpoints (Module 5)
- `GET /api/projects` & `POST /api/projects` — Scoped by role (`super_admin`: all; `admin_manager` / `employee`: assigned clients; `client` uses `/api/client/work`). Creation allowed for `super_admin` & assigned `admin_manager`.
- `PATCH /api/projects/:id` — Updates project status/dates (`super_admin` & assigned `admin_manager`).
- `GET /api/work-items` & `POST /api/work-items` — Lists/creates work items across stages. `employee` sees assigned clients/items and updates stages (`brief_received`..`delivered`); `super_admin` & `admin_manager` manage all stages & assignments.
- `PATCH /api/work-items/:id` — Updates stage, dates, assigned user, or external `https://` preview link.
- `POST /api/work-items/:id/comments` — Staff or owning `client` adds note; if `client` submits `revision_request`, increments `revision_count` and sets `stage = 'changes'`.
- `POST /api/work-items/:id/client-approve` — Owning `client` (derived from `ctx.clientId`) approves item -> sets `stage = 'approved'`, stamps `approved_by_user_id` & `approved_at`, logs `audit_logs` & adds `approval` comment.
- `GET /api/files` — Lists files filtered by `clientId`, `folder`, `projectId`, `workItemId` (`client` sees only `client_visible` files for `ctx.clientId`).
- `POST /api/files/presign-upload` & `POST /api/files/complete` & `POST /api/files/local-upload` — Authorized upload flow strictly for `super_admin` and assigned `admin_manager` (`employee` and `client` receive `403 FORBIDDEN`), supporting direct Backblaze B2 presigned PUT and local fallback.
- `GET /api/files/:id/download` — Enforces `assertClientAccess` + `visibility` check; returns `302` to 5-minute signed Backblaze B2 URL (or streams local dev file).
- `GET /api/client/work` — Strictly `client` role (`ctx.clientId` only): returns projects, all `work_items` (including draft/in-progress stages), comments, and `client_visible` files grouped by folder.

---

## 7. Security & Access Rules
- **Row-Level Tenant Isolation:** `assertClientAccess` enforced on every project, work item, comment, file upload, and file download (`Client A` cannot access `Client B` files or signed URLs).
- **Employee Scoping:** `employee` can access only assigned clients (`user_client_assignments`), cannot view `internal_only` financial data or unassigned clients, and cannot upload files or delete projects/files.
- **Upload & URL Hardening:** Validate MIME type and byte limit (`500 MB` video / `50 MB` assets) before issuing presigned upload; sanitize filenames to prevent traversal; allow only `https://` URLs on `external_preview_url` (never `javascript:` or `data:`).
- **Audit Logs:** Project creation, work item approvals/revisions, stage updates, and file uploads append immutable `audit_logs` entries.

---

## 8. Success Criteria
- [ ] Client A cannot list, comment on, approve, or download Client B's projects, work items, or files (`403 FORBIDDEN`)
- [ ] Assigned Employees can update work stages and download deliverables for assigned clients, while uploading files (`employee` / `client`) or accessing unassigned clients returns `403`
- [ ] Clients see draft/in-progress stages (`brief_received`..`review`) as well as final deliverables, can submit revision requests (incrementing `revision_count`), and can approve items with recorded identity + timestamp
- [ ] `internal_only` files are hidden and blocked (`403`) from `client` role downloads
- [ ] File presigning/upload validates allowlisted MIME types, byte limits, and traversal-free storage keys
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` pass cleanly

---

## 9. Resolved Decisions (Approved by Owner)
1. **File Uploads:** Phase 1 allows **only `super_admin` (Owner) and `admin_manager` (Admin/Manager)** to upload files. Both `employee` and `client` roles are blocked (`403 FORBIDDEN`) from upload endpoints (`presign-upload`, `complete`, `local-upload`).
2. **Client Revision Limit:** **Tracking only (`Option A`)** — no hard revision cap blocks client `Changes` requests; `revision_count` increments cleanly on every `revision_request` and is surfaced across staff and client views.
