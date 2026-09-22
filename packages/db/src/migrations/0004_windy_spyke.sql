CREATE TYPE "public"."beneficiary_status" AS ENUM('active', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."fund_hold_status" AS ENUM('active', 'released');--> statement-breakpoint
CREATE TYPE "public"."idempotency_status" AS ENUM('completed');--> statement-breakpoint
CREATE TYPE "public"."payout_intent_status" AS ENUM('reserved', 'cancelled');--> statement-breakpoint
CREATE TABLE "beneficiaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"pix_key" text NOT NULL,
	"status" "beneficiary_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "beneficiaries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fund_holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"payout_intent_id" uuid NOT NULL,
	"status" "fund_hold_status" DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"released_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "fund_holds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"status" "idempotency_status" DEFAULT 'completed' NOT NULL,
	"result_body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_scope_org_key_unique" UNIQUE("scope","organization_id","key")
);
--> statement-breakpoint
ALTER TABLE "idempotency_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payout_intents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"beneficiary_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"status" "payout_intent_status" DEFAULT 'reserved' NOT NULL,
	"reservation_journal_id" uuid NOT NULL,
	"cancellation_journal_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "payout_intents" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "beneficiaries" ADD CONSTRAINT "beneficiaries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_holds" ADD CONSTRAINT "fund_holds_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_holds" ADD CONSTRAINT "fund_holds_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "fund_holds" ADD CONSTRAINT "fund_holds_payout_intent_id_payout_intents_id_fk" FOREIGN KEY ("payout_intent_id") REFERENCES "public"."payout_intents"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_intents" ADD CONSTRAINT "payout_intents_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_intents" ADD CONSTRAINT "payout_intents_beneficiary_id_beneficiaries_id_fk" FOREIGN KEY ("beneficiary_id") REFERENCES "public"."beneficiaries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_intents" ADD CONSTRAINT "payout_intents_reservation_journal_id_journals_id_fk" FOREIGN KEY ("reservation_journal_id") REFERENCES "public"."journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_intents" ADD CONSTRAINT "payout_intents_cancellation_journal_id_journals_id_fk" FOREIGN KEY ("cancellation_journal_id") REFERENCES "public"."journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "beneficiaries_tenant_or_staff" ON "beneficiaries" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "beneficiaries"."organization_id"::text = current_setting('app.tenant_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "beneficiaries"."organization_id"::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "fund_holds_tenant_or_staff" ON "fund_holds" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "fund_holds"."organization_id"::text = current_setting('app.tenant_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "fund_holds"."organization_id"::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "idempotency_keys_tenant_or_staff" ON "idempotency_keys" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "idempotency_keys"."organization_id"::text = current_setting('app.tenant_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "idempotency_keys"."organization_id"::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "payout_intents_tenant_or_staff" ON "payout_intents" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "payout_intents"."organization_id"::text = current_setting('app.tenant_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "payout_intents"."organization_id"::text = current_setting('app.tenant_id', true));