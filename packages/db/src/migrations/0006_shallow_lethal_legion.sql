ALTER TABLE "outbox_events" ADD COLUMN "sequence" bigserial NOT NULL;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "resource_type" text NOT NULL;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD COLUMN "resource_id" text NOT NULL;--> statement-breakpoint
CREATE INDEX "outbox_events_org_sequence_idx" ON "outbox_events" USING btree ("organization_id","sequence");