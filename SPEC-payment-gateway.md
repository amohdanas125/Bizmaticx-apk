# Spec: `payment-gateway` (Phase 3 — Module 10)

Capability Map Index: [CAPABILITY-MAP.md](./CAPABILITY-MAP.md)
Depends On: [SPEC-billing-payments.md](./SPEC-billing-payments.md)
Blueprint Sections Covered: 2.3 (Payments & Receipts), 4.4 (`gateway` mode & auto reconciliation), 9 (Webhook signature verification & duplicate webhook prevention), 10 (Phase 3 Integrations).

---

## 1. Objective
Enable seamless, tamper-proof **Online Invoice Payments** via **Razorpay** (with an automated signed **Sandbox Test Adapter** when live Razorpay keys are absent):
- Clients on `/my-payments` can click **"Pay Online"** on `issued` or `partially_paid` invoices to create an order and pay full or partial outstanding balances.
- Owner (`super_admin`) & scoped Managers (`admin_manager`) can generate online payment orders/links for assigned clients on `/admin/payments`.
- Every capture — whether confirmed via checkout verification (`POST /api/payments/gateway/verify`) or asynchronous webhook (`POST /api/payments/gateway/webhook`) — enforces **HMAC-SHA256 signature verification** (`timingSafeEqual`) and **strict idempotency** (`gateway_webhook_events` + row-locked invoice balance reconciliation) so duplicate webhooks or replays **never** create duplicate payments or double-reduce invoice balances.

---

## 2. Data Model (`src/db/schema/payment-gateway.ts`)

1. **`gateway_orders`**
   - `id` (UUID PK)
   - `client_id` (UUID FK -> `clients.id`, `onDelete: 'restrict'`, not null)
   - `invoice_id` (UUID FK -> `invoices.id`, `onDelete: 'restrict'`, not null)
   - `created_by_user_id` (UUID FK -> `users.id`, not null)
   - `provider` (enum `'razorpay' | 'sandbox'`, not null)
   - `provider_order_id` (text, not null, unique)
   - `provider_payment_id` (text, nullable, partial unique index when not null)
   - `amount_paise` (bigint, not null)
   - `currency` (text, default `'INR'`, not null)
   - `status` (enum `'created' | 'authorized' | 'captured' | 'failed'`, default `'created'`, not null)
   - `checkout_url` (text, nullable)
   - `payment_id` (UUID FK -> `payments.id`, `onDelete: 'set null'`, nullable)
   - `receipt_ref` (text, not null)
   - `paid_at` (timestamp with time zone, nullable)
   - `failure_reason` (text, nullable)
   - `created_at`, `updated_at`
   - Indexes: `(client_id)`, `(invoice_id)`, `(status)`

2. **`gateway_webhook_events`**
   - `id` (UUID PK)
   - `provider` (text, not null)
   - `provider_event_id` (text, not null, unique)
   - `event_type` (text, not null)
   - `provider_order_id` (text, nullable)
   - `provider_payment_id` (text, nullable)
   - `signature_verified` (boolean, not null)
   - `processing_status` (enum `'processed' | 'ignored_duplicate' | 'ignored_unhandled' | 'failed'`, not null)
   - `payload_json` (jsonb, not null)
   - `processed_at` (timestamp with time zone, not null default now)

---

## 3. API Routes & Pages (`src/modules/payment-gateway/`)
- `GET /api/payments/gateway/orders`: list orders (Owner all, Manager assigned clients, Client own orders only; Employee `403`)
- `POST /api/payments/gateway/orders`: create gateway checkout order (`client` own invoice or `super_admin`/`admin_manager` assigned invoice; rejects paid/cancelled invoices or `amountPaise > outstandingPaise` with `422`)
- `POST /api/payments/gateway/verify`: server-side HMAC-SHA256 verification (`orderId|paymentId`) of browser checkout completion -> captures order + records `payments` (`mode: 'gateway'`) + updates invoice atomically
- `POST /api/payments/gateway/webhook`: unauthenticated signed webhook endpoint verifying `x-razorpay-signature` (`HMAC-SHA256` on raw body) BEFORE DB mutation; returns `401` on invalid signature and prevents duplicate processing on replayed `providerEventId` or already-captured `providerPaymentId`
- UI updates:
  - `/my-payments`: `"Pay Online"` button + Sandbox/Razorpay checkout modal + online order status list
  - `/admin/payments`: Online Payment Gateway orders section + **"Create Payment Link / Order"** action

---

## 4. Security & Acceptance Checklist
- [x] Client A cannot create or view gateway orders for Client B's invoices (`403 FORBIDDEN`)
- [x] Invalid HMAC signature on `/verify` (`403`/`422`) or `/webhook` (`401`) is blocked and leaves invoice balances unchanged
- [x] Replayed webhook events or `/verify` + webhook double-delivery never double-credit `payments` or `invoices.paidPaise`
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`, and Playwright E2E pass
