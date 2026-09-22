CREATE TYPE "public"."journal_line_direction" AS ENUM('debit', 'credit');--> statement-breakpoint
CREATE TYPE "public"."ledger_account_kind" AS ENUM('asset', 'liability', 'revenue');--> statement-breakpoint
CREATE TABLE "balance_projections" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"balance_cents" bigint NOT NULL,
	"last_journal_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "balance_projections" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "journal_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"journal_id" uuid NOT NULL,
	"account_id" uuid NOT NULL,
	"direction" "journal_line_direction" NOT NULL,
	"amount_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "journal_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "journals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"currency" text NOT NULL,
	"source_event_id" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "journals_source_event_unique" UNIQUE("source_event_id")
);
--> statement-breakpoint
ALTER TABLE "journals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ledger_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" "ledger_account_kind" NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"currency" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_accounts_org_code_unique" UNIQUE("organization_id","code")
);
--> statement-breakpoint
ALTER TABLE "ledger_accounts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "balance_projections" ADD CONSTRAINT "balance_projections_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "balance_projections" ADD CONSTRAINT "balance_projections_last_journal_id_journals_id_fk" FOREIGN KEY ("last_journal_id") REFERENCES "public"."journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_journal_id_journals_id_fk" FOREIGN KEY ("journal_id") REFERENCES "public"."journals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_id_ledger_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."ledger_accounts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "journals" ADD CONSTRAINT "journals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "balance_projections_read_tenant_or_staff" ON "balance_projections" AS PERMISSIVE FOR SELECT TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or exists (
        select 1 from ledger_accounts a
        where a.id = "balance_projections"."account_id" and a.organization_id::text = current_setting('app.tenant_id', true)
      ));--> statement-breakpoint
CREATE POLICY "journal_lines_tenant_or_staff" ON "journal_lines" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or exists (
        select 1 from journals j
        where j.id = "journal_lines"."journal_id" and j.organization_id::text = current_setting('app.tenant_id', true)
      )) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or exists (
        select 1 from journals j
        where j.id = "journal_lines"."journal_id" and j.organization_id::text = current_setting('app.tenant_id', true)
      ));--> statement-breakpoint
CREATE POLICY "journals_tenant_or_staff" ON "journals" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "journals"."organization_id"::text = current_setting('app.tenant_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "journals"."organization_id"::text = current_setting('app.tenant_id', true));--> statement-breakpoint
CREATE POLICY "ledger_accounts_tenant_or_staff" ON "ledger_accounts" AS PERMISSIVE FOR ALL TO "app_runtime" USING (current_setting('app.platform_staff', true) = 'true' or "ledger_accounts"."organization_id"::text = current_setting('app.tenant_id', true)) WITH CHECK (current_setting('app.platform_staff', true) = 'true' or "ledger_accounts"."organization_id"::text = current_setting('app.tenant_id', true));