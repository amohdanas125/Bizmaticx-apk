CREATE TYPE "public"."ad_platform" AS ENUM('meta_ads', 'google_ads');--> statement-breakpoint
CREATE TYPE "public"."ad_snapshot_source" AS ENUM('csv_import', 'manual_snapshot', 'meta_api');--> statement-breakpoint
CREATE TABLE "ad_campaign_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"platform" "ad_platform" NOT NULL,
	"campaign_name" text NOT NULL,
	"reporting_period_start" date NOT NULL,
	"reporting_period_end" date NOT NULL,
	"spend_paise" bigint NOT NULL,
	"impressions" integer DEFAULT 0 NOT NULL,
	"reach" integer DEFAULT 0 NOT NULL,
	"clicks" integer DEFAULT 0 NOT NULL,
	"leads_count" integer DEFAULT 0 NOT NULL,
	"cpl_paise" bigint DEFAULT 0 NOT NULL,
	"source" "ad_snapshot_source" DEFAULT 'manual_snapshot' NOT NULL,
	"external_campaign_id" text,
	"notes" text,
	"last_updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ad_campaign_snapshots" ADD CONSTRAINT "ad_campaign_snapshots_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ad_campaign_snapshots" ADD CONSTRAINT "ad_campaign_snapshots_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ad_snapshots_client_idx" ON "ad_campaign_snapshots" USING btree ("client_id");--> statement-breakpoint
CREATE INDEX "ad_snapshots_platform_idx" ON "ad_campaign_snapshots" USING btree ("platform");--> statement-breakpoint
CREATE INDEX "ad_snapshots_period_idx" ON "ad_campaign_snapshots" USING btree ("reporting_period_start","reporting_period_end");