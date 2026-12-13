ALTER TABLE "tenants" ADD COLUMN "suspension_reason" text;--> statement-breakpoint
-- contas já paradas: em atraso (tem past_due_since), fim de assinatura (cancelada) ou parada pelo dono do SaaS
UPDATE "tenants" SET "suspension_reason" = CASE
  WHEN "status" = 'suspended' AND "past_due_since" IS NOT NULL THEN 'overdue'
  WHEN "status" = 'cancelled' AND "plan" <> 'trial' THEN 'cancelled'
  ELSE 'admin' END
WHERE "status" IN ('suspended', 'cancelled');
