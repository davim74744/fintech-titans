CREATE TYPE "public"."security_event_type" AS ENUM('session_created', 'elevation_succeeded', 'elevation_failed');--> statement-breakpoint
CREATE TABLE "security_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"type" "security_event_type" NOT NULL,
	"metadata" jsonb,
	"ip_address" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "security_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "security_events" ADD CONSTRAINT "security_events_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "security_events_self_or_staff" ON "security_events" AS PERMISSIVE FOR SELECT TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "security_events"."user_id" = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "security_events_insert_self_or_staff" ON "security_events" AS PERMISSIVE FOR INSERT TO "app_runtime" WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "security_events"."user_id" = current_setting('app.user_id', true));