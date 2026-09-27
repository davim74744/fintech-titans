CREATE TABLE "recognized_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"device_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recognized_devices_user_device_unique" UNIQUE("user_id","device_id")
);
--> statement-breakpoint
ALTER TABLE "recognized_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "recognized_devices" ADD CONSTRAINT "recognized_devices_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "recognized_devices_self_or_staff" ON "recognized_devices" AS PERMISSIVE FOR SELECT TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "recognized_devices"."user_id" = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "recognized_devices_insert_self_or_staff" ON "recognized_devices" AS PERMISSIVE FOR INSERT TO "app_runtime" WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "recognized_devices"."user_id" = current_setting('app.user_id', true));--> statement-breakpoint
CREATE POLICY "recognized_devices_update_self_or_staff" ON "recognized_devices" AS PERMISSIVE FOR UPDATE TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "recognized_devices"."user_id" = current_setting('app.user_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "recognized_devices"."user_id" = current_setting('app.user_id', true));