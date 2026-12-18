CREATE TYPE "public"."expense_approval_status" AS ENUM('draft', 'submitted', 'approved', 'paid', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."expense_category" AS ENUM('salaries', 'freelancers', 'camera_shoot', 'travel', 'software', 'rent', 'internet', 'equipment', 'advertising', 'taxes', 'other');--> statement-breakpoint
CREATE TYPE "public"."expense_scope" AS ENUM('company_overhead', 'client_reimbursable', 'client_included_ad_spend');--> statement-breakpoint
CREATE TYPE "public"."recurrence_interval" AS ENUM('monthly', 'quarterly', 'yearly');--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"category" "expense_category" NOT NULL,
	"expense_scope" "expense_scope" DEFAULT 'company_overhead' NOT NULL,
	"amount_paise" bigint NOT NULL,
	"expense_date" date NOT NULL,
	"paid_to" text NOT NULL,
	"mode" "payment_mode" DEFAULT 'upi' NOT NULL,
	"reference" text,
	"client_id" uuid,
	"contract_id" uuid,
	"project_tag" text,
	"notes" text,
	"receipt_storage_key" text,
	"receipt_filename" text,
	"receipt_mime_type" text,
	"is_recurring" boolean DEFAULT false NOT NULL,
	"recurrence_interval" "recurrence_interval",
	"next_due_date" date,
	"approval_status" "expense_approval_status" DEFAULT 'draft' NOT NULL,
	"rejection_reason" text,
	"created_by" uuid NOT NULL,
	"submitted_at" timestamp with time zone,
	"approved_by" uuid,
	"approved_at" timestamp with time zone,
	"paid_by" uuid,
	"paid_at" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_contract_id_client_contracts_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."client_contracts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expenses_category_idx" ON "expenses" USING btree ("category");--> statement-breakpoint
CREATE INDEX "expenses_scope_idx" ON "expenses" USING btree ("expense_scope");--> statement-breakpoint
CREATE INDEX "expenses_status_idx" ON "expenses" USING btree ("approval_status");--> statement-breakpoint
CREATE INDEX "expenses_date_idx" ON "expenses" USING btree ("expense_date");--> statement-breakpoint
CREATE INDEX "expenses_client_idx" ON "expenses" USING btree ("client_id");