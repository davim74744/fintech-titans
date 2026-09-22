CREATE TYPE "public"."turnstile_mode" AS ENUM('managed', 'invisible');--> statement-breakpoint
CREATE TABLE "turnstile_settings" (
	"id" text PRIMARY KEY DEFAULT 'default' NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"mode" "turnstile_mode",
	"site_key" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
ALTER TABLE "turnstile_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "turnstile_settings" ADD CONSTRAINT "turnstile_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "turnstile_settings_public_read" ON "turnstile_settings" AS PERMISSIVE FOR SELECT TO "app_runtime" USING (true);--> statement-breakpoint
CREATE POLICY "turnstile_settings_insert_staff_only" ON "turnstile_settings" AS PERMISSIVE FOR INSERT TO "app_runtime" WITH CHECK (current_setting('app.platform_staff', true) = 'true');--> statement-breakpoint
CREATE POLICY "turnstile_settings_update_staff_only" ON "turnstile_settings" AS PERMISSIVE FOR UPDATE TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true') WITH CHECK (current_setting('app.platform_staff', true) = 'true');