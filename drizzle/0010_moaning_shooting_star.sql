CREATE TYPE "public"."reminder_channel" AS ENUM('whatsapp', 'email');--> statement-breakpoint
CREATE TYPE "public"."reminder_dispatch_status" AS ENUM('draft', 'sent', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."reminder_trigger_type" AS ENUM('payment_due', 'package_expiring', 'shoot_reminder', 'work_review', 'custom');--> statement-breakpoint
CREATE TABLE "message_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"trigger_type" "reminder_trigger_type" NOT NULL,
	"channel" "reminder_channel" NOT NULL,
	"subject" text,
	"body_template" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_templates_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "reminder_dispatches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"template_id" uuid,
	"trigger_type" "reminder_trigger_type" NOT NULL,
	"channel" "reminder_channel" NOT NULL,
	"recipient_name" text NOT NULL,
	"recipient_contact" text NOT NULL,
	"subject" text,
	"rendered_body" text NOT NULL,
	"dedupe_key" text,
	"status" "reminder_dispatch_status" DEFAULT 'draft' NOT NULL,
	"delivery_mode" text,
	"provider_message_id" text,
	"error_message" text,
	"reviewed_by_user_id" uuid,
	"sent_at" timestamp with time zone,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "message_templates" ADD CONSTRAINT "message_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_template_id_message_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."message_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reminder_dispatches" ADD CONSTRAINT "reminder_dispatches_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reminder_dispatches_client_idx" ON "reminder_dispatches" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "reminder_dispatches_status_idx" ON "reminder_dispatches" USING btree ("status");--> statement-breakpoint
CREATE INDEX "reminder_dispatches_trigger_idx" ON "reminder_dispatches" USING btree ("trigger_type");--> statement-breakpoint
CREATE UNIQUE INDEX "reminder_dispatches_dedupe_uq" ON "reminder_dispatches" USING btree ("dedupe_key") WHERE "reminder_dispatches"."dedupe_key" IS NOT NULL AND "reminder_dispatches"."status" IN ('draft', 'sent');