CREATE TYPE "public"."onboarding_invite_status" AS ENUM('pending', 'completed', 'revoked', 'expired');--> statement-breakpoint
CREATE TABLE "client_onboarding_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid,
	"lead_id" uuid,
	"branch_id" uuid,
	"invitee_name" text NOT NULL,
	"invitee_email" text NOT NULL,
	"invitee_phone" text NOT NULL,
	"suggested_package_id" uuid,
	"token_hash" text NOT NULL,
	"status" "onboarding_invite_status" DEFAULT 'pending' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"completed_at" timestamp with time zone,
	"submitted_profile_json" jsonb,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "client_onboarding_invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "client_onboarding_invites" ADD CONSTRAINT "client_onboarding_invites_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_onboarding_invites" ADD CONSTRAINT "client_onboarding_invites_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_onboarding_invites" ADD CONSTRAINT "client_onboarding_invites_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_onboarding_invites" ADD CONSTRAINT "client_onboarding_invites_suggested_package_id_packages_id_fk" FOREIGN KEY ("suggested_package_id") REFERENCES "public"."packages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_onboarding_invites" ADD CONSTRAINT "client_onboarding_invites_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "onboarding_invites_status_idx" ON "client_onboarding_invites" USING btree ("status");--> statement-breakpoint
CREATE INDEX "onboarding_invites_client_idx" ON "client_onboarding_invites" USING btree ("client_id");