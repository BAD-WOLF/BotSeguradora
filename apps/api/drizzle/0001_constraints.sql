-- Impede dois agendamentos ativos sobrepostos no mesmo recurso, mesmo sob concorrência
-- (dois clientes escolhendo o mesmo horário ao mesmo tempo em números diferentes).
CREATE EXTENSION IF NOT EXISTS btree_gist;--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist ("resource_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&)
  WHERE ("status" IN ('pending', 'confirmed'));--> statement-breakpoint
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_valid_range" CHECK ("ends_at" > "starts_at");--> statement-breakpoint
ALTER TABLE "availability_rules" ADD CONSTRAINT "availability_weekday" CHECK ("weekday" BETWEEN 0 AND 6);
