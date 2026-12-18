# Spec: `identity-access` (Module 1)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Blueprint Sections Covered: 2 (User Roles & Permissions), 3.1 (Client Login & Account), 4.7 (Team & Access), 11 (Security & Privacy), 12 (Acceptance Checklist).

---

## 1. Objective
Establish authentication, role-based access control (RBAC), client-level data isolation guards, and immutable audit logging for BizmaticX App:
- **Super Admin / Owner** is provisioned via a CLI seed script reading `.env.local` (`BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD`) and stored **hashed** in NeonDB PostgreSQL (never hardcoded in source code).
- **Admin / Manager**, **Employee / Freelancer**, and **Client** accounts are **Admin-created only** (public self-signup disabled).
- Admin creates a **User ID (`username` or email) + temporary password** for Clients and Employees and shares those credentials directly; on first login (`must_change_password = true`), the user must set a new personal password before accessing the portal. *(OTP login is deferred as optional in a later phase.)*
- **Super Admin / Owner** and **Admin / Manager** support TOTP MFA (can be enabled/required in Admin security settings and verified during login).
- Every server request and database query enforces role permissions and `client_id` ownership so Client A can never access Client B's records and Employees only see assigned clients/tasks.
- Every auth, user-management, and financial mutation records an immutable audit trail (`before_json`, `after_json`, actor, timestamp).

---

## 2. Tech Stack & Dependencies (Module Scope)
- **Runtime:** Next.js App Router (TypeScript) + Node.js `crypto` (`scrypt` password hashing, SHA-256 session token digests, RFC 6238 TOTP MFA)
- **Validation:** `zod`
- **Database:** NeonDB PostgreSQL via Drizzle ORM (`drizzle-orm`)

---

## 3. Commands
```bash
pnpm dev
pnpm typecheck
pnpm lint
pnpm test
pnpm db:generate
pnpm db:migrate
pnpm db:seed
```

---

## 4. Project Structure (Module Files)
```text
src/
  db/
    index.ts
    seed.ts                   # Reads .env BOOTSTRAP_ADMIN_* to seed/update Owner safely
    schema/
      identity.ts             # users, user_client_assignments, sessions, rate_limits, audit_logs
  modules/
    identity-access/
      types.ts                # Role enum, AuthContext, SafeUser, AuditLogInput
      contracts.ts            # Public boundary interface exported for downstream modules
      crypto.ts               # scrypt hash/verify, opaque tokens, SHA-256 digest, TOTP & AES-GCM helpers
      rate-limiter.ts         # PostgreSQL-backed sliding-window login rate limiter
      session.ts              # httpOnly/sameSite cookie issuance, validation, revocation
      guards.ts               # requireAuth, requireRole, requireOwnerApproval, assertClientAccess
      audit.ts                # recordAuditLog (runs inside caller DB transaction)
      service.ts              # Login, password change, MFA setup/verify, admin user creation, status updates
  app/
    (auth)/login/page.tsx     # Unified clean login UI (User ID/Email + Password, MFA step, first-login password reset)
    (portal)/...              # Role-aware dashboard shells (Owner/Admin, Employee, Client) + Admin Users page
    api/auth/...              # Route handlers (login, change-password, mfa setup/verify, logout, me)
    api/admin/users/...       # Owner/Admin user creation, temp password reset, status toggle
    api/admin/audit-logs/...  # Owner-only audit log viewer API
```

---

## 5. Data Model (`src/db/schema/identity.ts`)

1. **`users`**
   - `id` (UUID PK)
   - `name` (text, not null)
   - `username` (text, unique, not null — User ID or email used for login, normalized lowercase)
   - `email` (text, unique, nullable)
   - `phone` (text, nullable)
   - `role` (enum: `'super_admin' | 'admin_manager' | 'employee' | 'client'`)
   - `password_hash` (text, not null — `scrypt` salted hash)
   - `must_change_password` (boolean, not null default `true` — `false` for `.env`-seeded Owner or once user changes temp password)
   - `mfa_enabled` (boolean, not null default `false`)
   - `mfa_secret_encrypted` (text, nullable)
   - `client_id` (UUID, nullable — set when `role = 'client'` to bind the user strictly to one client tenant)
   - `status` (enum: `'active' | 'suspended'`, default `'active'`)
   - `created_by` (UUID FK -> `users.id`, nullable for seeded Owner)
   - `last_login_at` (timestamp with time zone, nullable)
   - `created_at`, `updated_at` (timestamps with time zone)

2. **`user_client_assignments`** (for `admin_manager` and `employee` assigned clients)
   - `id` (UUID PK)
   - `user_id` (UUID FK -> `users.id`, not null)
   - `client_id` (UUID, not null — links to `clients.id` added in Module 2)
   - `assigned_by` (UUID FK -> `users.id`, not null)
   - `created_at` (timestamp with time zone)
   - Unique index on `(user_id, client_id)`

3. **`sessions`**
   - `id` (UUID PK)
   - `user_id` (UUID FK -> `users.id`, not null)
   - `token_hash` (text, unique, not null — SHA-256 of opaque cookie token; raw token never stored)
   - `mfa_verified` (boolean, not null default `false`)
   - `ip_address` (text, nullable)
   - `user_agent` (text, nullable)
   - `expires_at` (timestamp with time zone, not null)
   - `revoked_at` (timestamp with time zone, nullable)
   - `created_at` (timestamp with time zone, not null)

4. **`rate_limits`** (shared across serverless instances in NeonDB)
   - `key` (text PK, e.g. `login:id:<username>` or `login:ip:<ip>`)
   - `count` (integer, not null)
   - `window_start` (timestamp with time zone, not null)
   - `expires_at` (timestamp with time zone, not null)

5. **`audit_logs`** (append-only; no update/delete APIs exposed)
   - `id` (UUID PK)
   - `actor_user_id` (UUID FK -> `users.id`, nullable for failed login attempts)
   - `action` (text, not null, e.g. `'user.created'`, `'auth.login_success'`, `'auth.password_changed'`)
   - `entity_type` (text, not null)
   - `entity_id` (text, not null)
   - `before_json` (jsonb, nullable)
   - `after_json` (jsonb, nullable)
   - `metadata_json` (jsonb, nullable — IP, user agent)
   - `created_at` (timestamp with time zone, not null default now)

---

## 6. Boundary Interfaces (`src/modules/identity-access/contracts.ts`)

```typescript
export type Role = 'super_admin' | 'admin_manager' | 'employee' | 'client';

export interface AuthContext {
  userId: string;
  username: string;
  name: string;
  role: Role;
  clientId: string | null;
  mustChangePassword: boolean;
  mfaEnabled: boolean;
  mfaVerified: boolean;
  sessionId: string;
}
```

### API Endpoints (Module 1)
- `POST /api/auth/login` — Unified User ID (`username`/`email`) + password login for all 4 roles. Rate-limited (`10` attempts / `15` min per IP and per identifier). Returns `{ status: 'AUTHENTICATED' | 'PASSWORD_CHANGE_REQUIRED' | 'MFA_REQUIRED', user }`.
- `POST /api/auth/change-password` — Authenticated user changes temporary/current password, sets `must_change_password = false`, records audit log.
- `POST /api/auth/mfa/setup` — Generates TOTP secret + `otpauth://` URI for authenticated `super_admin` / `admin_manager`.
- `POST /api/auth/mfa/verify` — Verifies 6-digit TOTP code, marks `session.mfa_verified = true`, activates MFA if setup pending.
- `POST /api/auth/logout` — Revokes active session in DB and clears cookie.
- `GET /api/auth/me` — Returns current authenticated user profile (never returns `password_hash` or `mfa_secret_encrypted`).
- `POST /api/admin/users` — `super_admin` (or `admin_manager` for `client` / `employee` only) creates a user with `username`, optional `email`/`phone`, role, `clientId` (required when `role === 'client'`), and either a provided or auto-generated temporary password. Returns created user + one-time temporary password (never retrievable later).
- `GET /api/admin/users` — `super_admin` lists all users; `admin_manager` lists only non-admin/assigned users.
- `POST /api/admin/users/:id/reset-password` — `super_admin` (or `admin_manager` for clients) generates/sets a new temporary password, sets `must_change_password = true`, revokes existing sessions, and logs audit event.
- `PATCH /api/admin/users/:id/status` — `super_admin` suspends/reactivates accounts and revokes active sessions on suspension.
- `GET /api/admin/audit-logs` — `super_admin` only, paginated audit log viewer.

---

## 7. Security & Access Rules
- Public registration (`/api/auth/register` or `/signup`) **does not exist**.
- `Client` role users **must** have a non-null `client_id` and can never query or mutate records belonging to a different `client_id`.
- Users with `must_change_password = true` are blocked (`403 PASSWORD_CHANGE_REQUIRED`) from protected portal APIs until they update their password via `/api/auth/change-password`.
- Users with `mfa_enabled = true` and `session.mfa_verified = false` are blocked (`403 MFA_REQUIRED`) from protected APIs until they verify TOTP via `/api/auth/mfa/verify`.
- `super_admin` seeding reads `BOOTSTRAP_ADMIN_EMAIL` and `BOOTSTRAP_ADMIN_PASSWORD` from environment variables only; `.env.local` is gitignored and never committed.

---

## 8. Success Criteria
- [ ] All 4 roles work with zero public self-signup and zero hardcoded passwords in source code
- [ ] Seed script safely creates/updates Owner from `.env` with `scrypt`-hashed password
- [ ] Admin can create a Client/Employee User ID + temporary password, and first login enforces password change before portal access
- [ ] Login endpoints enforce DB-backed rate limiting (`429` after 10 failed attempts in 15 min)
- [ ] TOTP MFA setup & verification works for Owner/Admin accounts
- [ ] `assertClientAccess` enforces strict Client A vs Client B isolation (`403` cross-tenant access)
- [ ] Suspending a user or resetting password immediately revokes active sessions
- [ ] `audit_logs` records all user creations, logins, password changes, resets, and status updates
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, and `pnpm build` pass cleanly
