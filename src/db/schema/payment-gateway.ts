import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { invoices, payments } from './billing-payments';
import { clients } from './clients-packages';
import { users } from './identity';

export const gatewayProviderEnum = pgEnum('gateway_provider', ['cashfree', 'sandbox']);

export const gatewayOrderStatusEnum = pgEnum('gateway_order_status', [
  'created',
  'authorized',
  'captured',
  'failed',
]);

export const gatewayWebhookProcessingEnum = pgEnum('gateway_webhook_processing_status', [
  'processed',
  'ignored_duplicate',
  'ignored_unhandled',
  'failed',
]);

export const gatewayOrders = pgTable(
  'gateway_orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: uuid('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'restrict' }),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id, { onDelete: 'restrict' }),
    createdByUserId: uuid('created_by_user_id')
      .notNull()
      .references(() => users.id),
    provider: gatewayProviderEnum('provider').notNull(),
    providerOrderId: text('provider_order_id').notNull().unique(),
    providerPaymentId: text('provider_payment_id'),
    amountPaise: bigint('amount_paise', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('INR'),
    status: gatewayOrderStatusEnum('status').notNull().default('created'),
    checkoutUrl: text('checkout_url'),
    paymentSessionId: text('payment_session_id'),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'set null' }),
    receiptRef: text('receipt_ref').notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    failureReason: text('failure_reason'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('gateway_orders_client_idx').on(table.clientId),
    index('gateway_orders_invoice_idx').on(table.invoiceId),
    index('gateway_orders_status_idx').on(table.status),
    uniqueIndex('gateway_orders_provider_payment_uq')
      .on(table.providerPaymentId)
      .where(sql`${table.providerPaymentId} IS NOT NULL`),
  ],
);

export const gatewayWebhookEvents = pgTable(
  'gateway_webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    provider: text('provider').notNull(),
    providerEventId: text('provider_event_id').notNull().unique(),
    eventType: text('event_type').notNull(),
    providerOrderId: text('provider_order_id'),
    providerPaymentId: text('provider_payment_id'),
    signatureVerified: boolean('signature_verified').notNull(),
    processingStatus: gatewayWebhookProcessingEnum('processing_status').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('gateway_webhook_order_idx').on(table.providerOrderId),
    index('gateway_webhook_status_idx').on(table.processingStatus),
  ],
);
