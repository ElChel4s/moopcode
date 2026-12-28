-- =============================================================================
-- MOOPCODE CONTROL PLANE :: MIGRACIÓN 202612220001_clients_operations.sql
-- Alineada 1:1 con el esquema existente en public.*
-- - Enlace QA <-> Tickets (linked_qa_id) y soporte operativo de client_tickets
-- - Tabla dedicada public.client_payment_receipts para comprobantes QR
-- - Índice único para upsert idempotente en public.client_secrets_vault
-- - Políticas RLS estrictas amarradas a public.is_factory_admin()
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Enriquecimiento de public.client_tickets (soporte/cambios + enlace QA)
-- Mantiene intacto el CHECK existente en ticket_type y status para compatibilidad.
-- -----------------------------------------------------------------------------
ALTER TABLE public.client_tickets
  ADD COLUMN IF NOT EXISTS code text,
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'MEDIA',
  ADD COLUMN IF NOT EXISTS estimated_bs numeric NULL,
  ADD COLUMN IF NOT EXISTS linked_qa_id uuid NULL
    REFERENCES public.client_qa_checklists(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'client_tickets'
      AND con.conname = 'client_tickets_priority_check'
  ) THEN
    ALTER TABLE public.client_tickets
      ADD CONSTRAINT client_tickets_priority_check
      CHECK (priority IN ('ALTA', 'MEDIA', 'BAJA'));
  END IF;
END
$$;

-- Backfill legible para tickets existentes sin código
WITH numbered_tickets AS (
  SELECT
    id,
    'TCK-' || (100 + ROW_NUMBER() OVER (ORDER BY created_at ASC, id ASC))::text AS generated_code
  FROM public.client_tickets
  WHERE code IS NULL OR btrim(code) = ''
)
UPDATE public.client_tickets t
SET code = n.generated_code
FROM numbered_tickets n
WHERE t.id = n.id;

CREATE INDEX IF NOT EXISTS idx_client_tickets_client_created
  ON public.client_tickets (client_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_tickets_linked_qa
  ON public.client_tickets (linked_qa_id)
  WHERE linked_qa_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. Tabla dedicada: public.client_payment_receipts (Comprobantes de pago QR)
-- Separada de client_tickets para manejar montos, banco, referencia y revisión.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.client_payment_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients_registry(id) ON DELETE CASCADE,
  concept text NOT NULL,
  amount_bs numeric NOT NULL CHECK (amount_bs > 0),
  bank text NOT NULL,
  reference_code text NOT NULL,
  receipt_url text NULL,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'VALIDATED', 'OBSERVED')),
  review_notes text NULL,
  reviewed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_client_payment_receipts_client_created
  ON public.client_payment_receipts (client_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_payment_receipts_status
  ON public.client_payment_receipts (status);

-- -----------------------------------------------------------------------------
-- 3. Índices de apoyo en Bóveda, Logs y Checklist QA
-- -----------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS idx_client_secrets_vault_client_label
  ON public.client_secrets_vault (client_id, secret_label);

CREATE INDEX IF NOT EXISTS idx_secrets_access_logs_client_accessed
  ON public.secrets_access_logs (client_id, accessed_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_backups_client_created
  ON public.client_backups (client_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_client_qa_checklists_client
  ON public.client_qa_checklists (client_id);

-- -----------------------------------------------------------------------------
-- 4. Políticas RLS estrictas amarradas a public.is_factory_admin()
-- -----------------------------------------------------------------------------
ALTER TABLE public.clients_registry ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sales_pipeline ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_installed_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_secrets_vault ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.secrets_access_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_qa_checklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_delivery_docs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_payment_receipts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "clients_registry_factory_admin_all" ON public.clients_registry;
CREATE POLICY "clients_registry_factory_admin_all"
  ON public.clients_registry
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "sales_pipeline_factory_admin_all" ON public.sales_pipeline;
CREATE POLICY "sales_pipeline_factory_admin_all"
  ON public.sales_pipeline
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "client_installed_modules_factory_admin_all" ON public.client_installed_modules;
CREATE POLICY "client_installed_modules_factory_admin_all"
  ON public.client_installed_modules
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "client_secrets_vault_factory_admin_all" ON public.client_secrets_vault;
CREATE POLICY "client_secrets_vault_factory_admin_all"
  ON public.client_secrets_vault
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "secrets_access_logs_factory_admin_all" ON public.secrets_access_logs;
CREATE POLICY "secrets_access_logs_factory_admin_all"
  ON public.secrets_access_logs
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "client_backups_factory_admin_all" ON public.client_backups;
CREATE POLICY "client_backups_factory_admin_all"
  ON public.client_backups
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "client_qa_checklists_factory_admin_all" ON public.client_qa_checklists;
CREATE POLICY "client_qa_checklists_factory_admin_all"
  ON public.client_qa_checklists
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "client_tickets_factory_admin_all" ON public.client_tickets;
CREATE POLICY "client_tickets_factory_admin_all"
  ON public.client_tickets
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "client_delivery_docs_factory_admin_all" ON public.client_delivery_docs;
CREATE POLICY "client_delivery_docs_factory_admin_all"
  ON public.client_delivery_docs
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "client_payment_receipts_factory_admin_all" ON public.client_payment_receipts;
CREATE POLICY "client_payment_receipts_factory_admin_all"
  ON public.client_payment_receipts
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

COMMIT;
