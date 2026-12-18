CREATE TABLE "portal_theme_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"preset_key" text NOT NULL,
	"canvas_hex" text NOT NULL,
	"accent_hex" text NOT NULL,
	"accent_secondary_hex" text NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "portal_theme_settings" ADD CONSTRAINT "portal_theme_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;