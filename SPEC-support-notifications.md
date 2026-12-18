# Spec: `support-notifications` (Phase 2 — Module 9, Final Phase 2 Module)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-clients-packages.md](./SPEC-clients-packages.md), [SPEC-billing-payments.md](./SPEC-billing-payments.md), [SPEC-operations-shoots.md](./SPEC-operations-shoots.md)
Blueprint Sections Covered: 3.2 (Unread Notifications), 3.6 (Support Ticket/Request & Notifications for Payment Due, Package Expiry, Work Approval, Deliverables), 4.1 (Pending Client Approvals & Notifications), 6 (Client Requests & Notifications), 7 (`support_tickets`, `notifications`), 10 (Phase 2 Operations).

---

## 1. Objective
Complete **Phase 2 (`Operations`)** with a tenant-isolated **Client Support Ticketing System** and a **Unified In-App Notifications Center** across Admin, Staff, and Client portals:
- **Client Support Tickets (`/support` for Staff/Admin, `/my-support` for Client):**
  - Clients can open tickets categorized by `deliverables | billing | shoot | ads | access | general`, set priority (`low | medium | high | urgent`), describe their request, and view real-time status & replies.
  - Staff & Admins can triage tickets (`open -> in_progress -> waiting_on_client -> resolved -> closed`), assign an owner, send **Client-Visible Replies**, or record **Internal Staff Notes** (never shown to clients).
  - Row-level isolation via `assertClientAccess`: Client A cannot read, reply to, or download attachments from Client B's support tickets (`403 FORBIDDEN`).
- **Unified In-App Notification Center (`/api/notifications`, `POST /api/notifications/read`, Portal Header Notification Drawer):**
  - Surfaces persisted `notifications` records (e.g. payment receipts, ticket updates) alongside live actionable alerts computed cleanly per role:
    - **Client:** Package expiring within 7 days, unpaid/overdue invoices, work items ready for review, upcoming shoots awaiting confirmation, unread notifications.
    - **Owner / Admin:** Pending contract/invoice/expense approvals, follow-ups due today, open support tickets, overdue tasks.
    - **Employee:** Overdue/due-today assigned tasks and upcoming shoot dates.

---

## 2. Data Model (`src/db/schema/support-notifications.ts`)

1. **`support_tickets`**
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'cascade'`, not null)
   - `created_by_user_id` (UUID FK -> `users.id`, not null)
   - `category` (enum `support_category`: `'deliverables' | 'billing' | 'shoot' | 'ads' | 'access' | 'general'`, default `'general'`)
   - `priority` (enum `support_priority`: `'low' | 'medium' | 'high' | 'urgent'`, default `'medium'`)
   - `status` (enum `support_status`: `'open' | 'in_progress' | 'waiting_on_client' | 'resolved' | 'closed'`, default `'open'`)
   - `subject` (text, not null)
   - `description` (text, not null)
   - `attachment_storage_key` (text, nullable)
   - `attachment_filename` (text, nullable)
   - `attachment_mime_type` (text, nullable)
   - `assigned_to_user_id` (UUID FK -> `users.id`, `onDelete: 'set null'`, nullable)
   - `resolved_at` (timestamp with time zone, nullable)
   - `created_at`, `updated_at` (timestamps)
   - Indexes: `(client_id)`, `(status)`, `(assigned_to_user_id)`

2. **`support_ticket_replies`**
   - `id` (UUID PK)
   - `ticket_id` (UUID FK -> `support_tickets.id`, `onDelete: 'cascade'`, not null)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'cascade'`, not null)
   - `author_user_id` (UUID FK -> `users.id`, not null)
   - `is_internal_note` (boolean, not null default `false`)
   - `body` (text, not null)
   - `created_at` (timestamp with time zone, not null default now)
   - Index: `(ticket_id)`

*(Reuses existing `notifications` table from `src/db/schema/billing-payments.ts` without duplicate table creation.)*

---

## 3. API Routes & Pages (`src/modules/support-notifications/`)
- `GET /api/support-tickets`, `POST /api/support-tickets`
- `PATCH /api/support-tickets/:id` (status, priority, assignee)
- `GET /api/support-tickets/:id/replies`, `POST /api/support-tickets/:id/replies`
- `POST /api/support-tickets/attachment-upload`, `GET /api/support-tickets/:id/attachment` (strictly scoped)
- `GET /api/notifications`, `POST /api/notifications/read`
- UI: `/support` (Agency Support Desk), `/my-support` (Client Support Portal), Header Bell Drawer in `PortalShell.tsx`.

---

## 4. Security & Acceptance Criteria
- [x] Client A cannot list, view replies, post replies, or download attachments on Client B's support tickets (`403 FORBIDDEN`)
- [x] `is_internal_note = true` replies are stripped/blocked from `client` responses
- [x] Client replying to a resolved/waiting ticket updates status cleanly; ticket creations, status changes & internal/public replies emit immutable `audit_logs` & `notifications`
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and Playwright E2E pass

---

## 5. Resolved Decisions (Approved by Owner)
1. **Client Ticket Attachments:** Clients can upload screenshot/PDF attachments (JPEG, PNG, WebP, PDF up to 10 MB, magic-byte verified) when creating a support ticket (`POST /api/support-tickets/attachment-upload`); attachments use tenant-isolated expiring signed/streamed downloads (`GET /api/support-tickets/:id/attachment`).
2. **Employee Support Access:** Assigned `employee` staff (`user_client_assignments`) can view their assigned clients' support tickets and post both replies and `internal_only` notes (`403 FORBIDDEN` for unassigned clients), while ticket status/assignee triage is restricted to `super_admin` and assigned `admin_manager` (or assignee).
