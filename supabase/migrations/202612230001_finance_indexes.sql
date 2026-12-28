-- =============================================================================
-- MOOPCODE CONTROL PLANE :: MIGRACIÓN 202612230001_finance_indexes.sql
-- Índices de rendimiento y políticas RLS para /finance sobre tablas existentes:
-- - public.agency_financial_ledger
-- - public.clients_registry
-- - public.billing_automation_logs
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. Índices para ordenamiento y filtrado rápido en /finance
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_agency_financial_ledger_tx_date
  ON public.agency_financial_ledger (transaction_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_agency_financial_ledger_entry_type_date
  ON public.agency_financial_ledger (entry_type, transaction_date DESC);

CREATE INDEX IF NOT EXISTS idx_agency_financial_ledger_client
  ON public.agency_financial_ledger (client_id)
  WHERE client_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_clients_registry_hosting_due
  ON public.clients_registry (next_due_date ASC)
  WHERE monthly_hosting_bs > 0;

CREATE INDEX IF NOT EXISTS idx_billing_automation_logs_created
  ON public.billing_automation_logs (created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. RLS estricto amarrado a public.is_factory_admin()
-- -----------------------------------------------------------------------------
ALTER TABLE public.agency_financial_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_automation_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "agency_financial_ledger_factory_admin_all" ON public.agency_financial_ledger;
CREATE POLICY "agency_financial_ledger_factory_admin_all"
  ON public.agency_financial_ledger
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "billing_automation_logs_factory_admin_all" ON public.billing_automation_logs;
CREATE POLICY "billing_automation_logs_factory_admin_all"
  ON public.billing_automation_logs
  FOR ALL
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

COMMIT;
