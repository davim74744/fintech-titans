CREATE TYPE "public"."notification_category" AS ENUM('sale', 'payout', 'security', 'partner_outage', 'divergence', 'export_ready');--> statement-breakpoint
CREATE TYPE "public"."notification_channel" AS ENUM('in_app', 'email');--> statement-breakpoint
CREATE TYPE "public"."notification_delivery_status" AS ENUM('sent', 'pending', 'failed', 'suppressed');--> statement-breakpoint
CREATE TABLE "notification_deliveries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"recipient_id" text NOT NULL,
	"channel" "notification_channel" NOT NULL,
	"template_version" integer DEFAULT 1 NOT NULL,
	"status" "notification_delivery_status" DEFAULT 'pending' NOT NULL,
	"sent_at" timestamp with time zone,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_deliveries_dedup_unique" UNIQUE("notification_id","recipient_id","channel","template_version")
);
--> statement-breakpoint
ALTER TABLE "notification_deliveries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notification_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"category" "notification_category" NOT NULL,
	"in_app_enabled" boolean DEFAULT true NOT NULL,
	"email_enabled" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_preferences_user_org_category_unique" UNIQUE("user_id","organization_id","category")
);
--> statement-breakpoint
ALTER TABLE "notification_preferences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notification_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" uuid NOT NULL,
	"recipient_id" text NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_recipients_notification_recipient_unique" UNIQUE("notification_id","recipient_id")
);
--> statement-breakpoint
ALTER TABLE "notification_recipients" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"category" "notification_category" NOT NULL,
	"title" text NOT NULL,
	"body" jsonb NOT NULL,
	"resource_type" text NOT NULL,
	"resource_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notifications_event_id_unique" UNIQUE("event_id")
);
--> statement-breakpoint
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_recipient_id_user_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_recipients" ADD CONSTRAINT "notification_recipients_notification_id_notifications_id_fk" FOREIGN KEY ("notification_id") REFERENCES "public"."notifications"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_recipients" ADD CONSTRAINT "notification_recipients_recipient_id_user_id_fk" FOREIGN KEY ("recipient_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_event_id_outbox_events_id_fk" FOREIGN KEY ("event_id") REFERENCES "public"."outbox_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "notification_deliveries_self_or_staff" ON "notification_deliveries" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "notification_deliveries"."recipient_id" = current_setting('app.user_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "notification_deliveries"."recipient_id" = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "notification_preferences_self_or_staff" ON "notification_preferences" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "notification_preferences"."user_id" = current_setting('app.user_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "notification_preferences"."user_id" = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "notification_recipients_self_or_staff" ON "notification_recipients" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "notification_recipients"."recipient_id" = current_setting('app.user_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "notification_recipients"."recipient_id" = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "notifications_tenant_or_staff" ON "notifications" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "notifications"."organization_id"::text = current_setting('app.tenant_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "notifications"."organization_id"::text = current_setting('app.tenant_id', true));