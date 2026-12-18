CREATE TYPE "public"."automation_action_mode" AS ENUM('in_app_notification', 'reminder_draft_and_notification');--> statement-breakpoint
CREATE TYPE "public"."automation_rule_type" AS ENUM('invoice_overdue_digest', 'package_expiry_alert', 'lead_stale_followup', 'task_overdue_digest');--> statement-breakpoint
CREATE TABLE "automation_rules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"rule_type" "automation_rule_type" NOT NULL,
	"days_threshold" integer DEFAULT 3 NOT NULL,
	"action_mode" "automation_action_mode" DEFAULT 'in_app_notification' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_run_summary_json" jsonb,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "automation_rules_name_unique" UNIQUE("name")
);
--> statement-breakpoint
ALTER TABLE "automation_rules" ADD CONSTRAINT "automation_rules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;