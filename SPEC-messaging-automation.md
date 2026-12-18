# Spec: `messaging-automation` (Phase 3 — Module 11)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-clients-packages.md](./SPEC-clients-packages.md), [SPEC-billing-payments.md](./SPEC-billing-payments.md), [SPEC-operations-shoots.md](./SPEC-operations-shoots.md)
Blueprint Sections Covered: 4.4 (WhatsApp/email reminder templates; Admin reviews before sending), 10 (Phase 3 Integrations).

---

## 1. Objective
Automate **Client WhatsApp & Email Reminder Drafts** with an **Admin Review-Before-Send Queue**:
- **Reusable Templates (`message_templates`):** Owner (`super_admin`) manages reusable WhatsApp & Email templates (`payment_due`, `package_expiring`, `shoot_reminder`, `work_review`, `custom`) with variable placeholders (`{{contact_name}}`, `{{business_name}}`, `{{amount}}`, `{{invoice_no}}`, `{{due_date}}`, `{{end_date}}`, `{{shoot_date}}`, `{{shoot_title}}`).
- **Automated Rule Generator:** Scans unpaid/overdue invoices, contracts expiring within 7 days, unconfirmed upcoming shoots, and deliverables awaiting client review to build personalized **Drafts** (`reminder_dispatches`) — preventing duplicate same-day drafts via `dedupe_key`.
- **Review-Before-Send & Dispatch:** Owner & scoped Managers preview, optionally edit, and 1-click **Approve & Send** (`Resend` API / `WhatsApp Cloud API` when env keys exist, otherwise safe `wa.me` deep-link / sandbox log) with immutable `audit_logs`.

---

## 2. Data Model (`src/db/schema/messaging-automation.ts`)
1. **`message_templates`** (`id`, `name` unique, `trigger_type`, `channel`, `subject`, `body_template`, `is_active`, `created_by`, `created_at`, `updated_at`)
2. **`reminder_dispatches`** (`id`, `client_id`, `template_id`, `trigger_type`, `channel`, `recipient_name`, `recipient_contact`, `subject`, `rendered_body`, `dedupe_key`, `status`, `delivery_mode`, `provider_message_id`, `error_message`, `reviewed_by_user_id`, `sent_at`, `created_by_user_id`, `created_at`, `updated_at`)

---

## 3. API Routes & UI (`src/modules/messaging-automation/`)
- `GET /api/reminders/templates`, `POST /api/reminders/templates`, `PATCH /api/reminders/templates/:id` (`super_admin` for mutations)
- `GET /api/reminders`, `POST /api/reminders` (manual custom draft), `POST /api/reminders/generate` (rule-based batch generator)
- `PATCH /api/reminders/:id` (edit draft or cancel), `POST /api/reminders/:id/send` (approve & dispatch)
- UI Page: `/admin/reminders` + Sidebar link **Reminders Queue** (`super_admin`, `admin_manager`)

---

## 4. Security & Acceptance Checklist
- [x] Only `super_admin` can create or modify reusable `message_templates` (`403` for Manager/Employee/Client)
- [x] `admin_manager` generates/views/sends reminders ONLY for assigned clients (`403` for unassigned client); `employee` and `client` blocked (`403`)
- [x] Same-day batch generation is idempotent (`dedupe_key`) and dispatches write immutable `audit_logs`
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and Playwright E2E pass
