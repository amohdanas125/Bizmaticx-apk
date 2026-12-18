CREATE TYPE "public"."gateway_order_status" AS ENUM('created', 'authorized', 'captured', 'failed');--> statement-breakpoint
CREATE TYPE "public"."gateway_provider" AS ENUM('razorpay', 'sandbox');--> statement-breakpoint
CREATE TYPE "public"."gateway_webhook_processing_status" AS ENUM('processed', 'ignored_duplicate', 'ignored_unhandled', 'failed');--> statement-breakpoint
CREATE TABLE "gateway_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"provider" "gateway_provider" NOT NULL,
	"provider_order_id" text NOT NULL,
	"provider_payment_id" text,
	"amount_paise" bigint NOT NULL,
	"currency" text DEFAULT 'INR' NOT NULL,
	"status" "gateway_order_status" DEFAULT 'created' NOT NULL,
	"checkout_url" text,
	"payment_id" uuid,
	"receipt_ref" text NOT NULL,
	"paid_at" timestamp with time zone,
	"failure_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gateway_orders_provider_order_id_unique" UNIQUE("provider_order_id")
);
--> statement-breakpoint
CREATE TABLE "gateway_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"provider_event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"provider_order_id" text,
	"provider_payment_id" text,
	"signature_verified" boolean NOT NULL,
	"processing_status" "gateway_webhook_processing_status" NOT NULL,
	"payload_json" jsonb NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gateway_webhook_events_provider_event_id_unique" UNIQUE("provider_event_id")
);
--> statement-breakpoint
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gateway_orders" ADD CONSTRAINT "gateway_orders_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gateway_orders_client_idx" ON "gateway_orders" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "gateway_orders_invoice_idx" ON "gateway_orders" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "gateway_orders_status_idx" ON "gateway_orders" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "gateway_orders_provider_payment_uq" ON "gateway_orders" USING btree ("provider_payment_id") WHERE "gateway_orders"."provider_payment_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "gateway_webhook_order_idx" ON "gateway_webhook_events" USING btree ("provider_order_id");--> statement-breakpoint
CREATE INDEX "gateway_webhook_status_idx" ON "gateway_webhook_events" USING btree ("processing_status");