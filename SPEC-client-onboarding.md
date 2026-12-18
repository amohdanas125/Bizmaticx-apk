# Spec: `client-onboarding` (Phase 4 — Module 14)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-clients-packages.md](./SPEC-clients-packages.md), [SPEC-crm-leads.md](./SPEC-crm-leads.md), [SPEC-multi-branch-teams.md](./SPEC-multi-branch-teams.md)
Blueprint Sections Covered: 10 (Phase 4 Scale — Client Self-Service Onboarding).

---

## 1. Objective
Provide a zero-friction, security-hardened **Invite-Only Client Self-Service Onboarding Portal** (`/onboard/[token]`):
- Preserves the global security policy (**no open public self-signup**): only Owner (`super_admin`) or scoped Managers (`admin_manager`) can mint a single-use cryptographic invite link expiring in 7 days (default).
- Clients open `/onboard/[token]`, verify business/GSTIN & billing info, provide their brand brief & social handles, choose an optional starter package preference (`Ignite | Elevate | Dominate`), and set their own personal User ID & strong password.
- Submission atomically activates the `clients` record (and optionally converts the linked CRM `leads` row), provisions an active `client` login with `mustChangePassword: false`, records an optional `contract_requests` item, invalidates the invite token (`status: 'completed'`), notifies the inviting team, and logs immutable `audit_logs`.

---

## 2. Data Model (`src/db/schema/client-onboarding.ts`)
- **`client_onboarding_invites`**: `id`, `client_id` (nullable FK), `lead_id` (nullable FK), `branch_id` (nullable FK), `invitee_name`, `invitee_email`, `invitee_phone`, `suggested_package_id` (nullable FK), `token_hash` (unique SHA-256), `status` (`pending | completed | revoked | expired`), `expires_at`, `completed_at`, `submitted_profile_json`, `created_by`, `created_at`, `updated_at`.

---

## 3. API Routes & UI (`src/modules/client-onboarding/`)
- `GET /api/onboarding/invites`, `POST /api/onboarding/invites`, `POST /api/onboarding/invites/:id/revoke`
- `GET /api/onboarding/public/:token`, `POST /api/onboarding/public/:token`
- UI Pages: `/admin/onboarding` (**Client Onboarding Invites**) and `/onboard/[token]` (public tokenized self-onboarding page)

---

## 4. Security & Acceptance Checklist
- [x] Raw invite tokens are never stored in DB (only SHA-256 `token_hash`); expired/revoked/used tokens return `410/409` cleanly
- [x] Submitting an onboarding invite locks the row (`FOR UPDATE`) so concurrent double-submit cannot create duplicate users or clients
- [x] Inviting team gets notified and immutable `audit_logs` record creation, revocation & completion
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and Playwright E2E pass
