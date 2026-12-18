CREATE TABLE "invoice_payment_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"token_encrypted" text NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_viewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invoice_payment_links_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "invoice_proof_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"amount_paise" bigint NOT NULL,
	"mode" "payment_mode" DEFAULT 'upi' NOT NULL,
	"reference" text NOT NULL,
	"paid_at" date NOT NULL,
	"proof_storage_key" text,
	"proof_filename" text,
	"proof_mime_type" text,
	"notes" text,
	"status" text DEFAULT 'pending_review' NOT NULL,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"rejection_reason" text,
	"payment_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"user_agent" text,
	"sound_enabled" boolean DEFAULT true NOT NULL,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"last_success_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "reminder_dispatches" DROP CONSTRAINT "reminder_dispatches_created_by_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "auto_reminders_enabled" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "reminder_mode" text DEFAULT 'auto_send' NOT NULL;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "reminders_paused_until" date;--> statement-breakpoint
ALTER TABLE "clients" ADD COLUMN "reminders_pause_reason" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "auto_reminders_paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "reminders_paused_until" date;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "reminders_pause_reason" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "dunning_stage" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "last_reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "dunning_stage" text;--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "meta_template_name" text;--> statement-breakpoint
ALTER TABLE "message_templates" ADD COLUMN "meta_template_language" text DEFAULT 'en' NOT NULL;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD COLUMN "invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD COLUMN "dunning_stage" text;--> statement-breakpoint
ALTER TABLE "invoice_payment_links" ADD CONSTRAINT "invoice_payment_links_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_payment_links" ADD CONSTRAINT "invoice_payment_links_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_proof_submissions" ADD CONSTRAINT "invoice_proof_submissions_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_proof_submissions" ADD CONSTRAINT "invoice_proof_submissions_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_proof_submissions" ADD CONSTRAINT "invoice_proof_submissions_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invoice_proof_submissions" ADD CONSTRAINT "invoice_proof_submissions_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invoice_payment_links_active_invoice_uq" ON "invoice_payment_links" USING btree ("invoice_id") WHERE "invoice_payment_links"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "invoice_payment_links_client_idx" ON "invoice_payment_links" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "invoice_proof_submissions_invoice_idx" ON "invoice_proof_submissions" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "invoice_proof_submissions_client_idx" ON "invoice_proof_submissions" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "invoice_proof_submissions_status_idx" ON "invoice_proof_submissions" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "push_subscriptions_user_endpoint_uq" ON "push_subscriptions" USING btree ("user_id","endpoint");--> statement-breakpoint
CREATE INDEX "push_subscriptions_user_idx" ON "push_subscriptions" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminder_dispatches_invoice_idx" ON "reminder_dispatches" USING btree ("invoice_id");