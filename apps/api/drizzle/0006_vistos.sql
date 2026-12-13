ALTER TABLE "appointments" ADD COLUMN "seen_at" timestamp with time zone;--> statement-breakpoint
-- agendamentos que já existiam não acendem a bolinha da Agenda
UPDATE "appointments" SET "seen_at" = "created_at" WHERE "seen_at" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "appt_unseen_idx" ON "appointments" ("tenant_id") WHERE "seen_at" IS NULL;
