-- =============================================================================
-- MOOPCODE MODULE :: trx-core v1.0.0
-- Archivo: 003_rls.sql
-- Políticas Row Level Security (RLS) aisladas por org_id en las 10 tablas trx_*.
--
-- INTEGRACIÓN CON auth-rbac:
--   1. Reemplaza public.trx_current_org_id() si tu proyecto resuelve el tenant
--      desde una tabla de membresías (ej. auth_user_roles.tenant_id).
--   2. Para restringir acciones sensibles (void, refund, config, close session),
--      enlaza aquí tu helper RBAC de auth-rbac, por ejemplo:
--        AND public.auth_has_permission(auth.uid(), org_id, 'trx:payments.void')
--      o, en despliegues single-admin de MoopCode Control Plane:
--        OR public.is_factory_admin()
-- =============================================================================

BEGIN;

-- Helper agnóstico para resolver org_id del JWT actual de Supabase Auth
CREATE OR REPLACE FUNCTION public.trx_current_org_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(auth.jwt() ->> 'org_id', '')::uuid,
    NULLIF(auth.jwt() -> 'app_metadata' ->> 'org_id', '')::uuid
  );
$$;

-- Habilitar RLS en las 10 tablas del módulo trx-core
ALTER TABLE public.trx_config        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_sequences     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_accounts      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_categories    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_orders        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_order_items   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_payments      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_transfers     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trx_audit_log     ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 1. trx_config (enlazar permiso 'trx:config.manage' de auth-rbac para escritura)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_config_org_isolation" ON public.trx_config;
CREATE POLICY "trx_config_org_isolation"
  ON public.trx_config
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 2. trx_sequences
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_sequences_org_isolation" ON public.trx_sequences;
CREATE POLICY "trx_sequences_org_isolation"
  ON public.trx_sequences
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 3. trx_accounts (enlazar 'trx:accounts.manage' para INSERT/UPDATE)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_accounts_org_isolation" ON public.trx_accounts;
CREATE POLICY "trx_accounts_org_isolation"
  ON public.trx_accounts
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 4. trx_categories (enlazar 'trx:categories.manage' para INSERT/UPDATE)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_categories_org_isolation" ON public.trx_categories;
CREATE POLICY "trx_categories_org_isolation"
  ON public.trx_categories
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 5. trx_cash_sessions (enlazar 'trx:sessions.open' / 'trx:sessions.close')
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_cash_sessions_org_isolation" ON public.trx_cash_sessions;
CREATE POLICY "trx_cash_sessions_org_isolation"
  ON public.trx_cash_sessions
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 6. trx_orders (enlazar 'trx:orders.create' / 'trx:orders.void')
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_orders_org_isolation" ON public.trx_orders;
CREATE POLICY "trx_orders_org_isolation"
  ON public.trx_orders
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 7. trx_order_items
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_order_items_org_isolation" ON public.trx_order_items;
CREATE POLICY "trx_order_items_org_isolation"
  ON public.trx_order_items
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 8. trx_payments (enlazar 'trx:payments.create' / 'trx:payments.void' / 'refund')
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_payments_org_isolation" ON public.trx_payments;
CREATE POLICY "trx_payments_org_isolation"
  ON public.trx_payments
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 9. trx_transfers (enlazar 'trx:transfers.create')
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_transfers_org_isolation" ON public.trx_transfers;
CREATE POLICY "trx_transfers_org_isolation"
  ON public.trx_transfers
  FOR ALL
  TO authenticated
  USING (org_id = public.trx_current_org_id())
  WITH CHECK (org_id = public.trx_current_org_id());

-- -----------------------------------------------------------------------------
-- 10. trx_audit_log (inmutable: solo SELECT e INSERT; sin UPDATE ni DELETE)
--     Enlazar 'trx:audit.read' de auth-rbac para restringir SELECT a auditores.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "trx_audit_log_select_org" ON public.trx_audit_log;
CREATE POLICY "trx_audit_log_select_org"
  ON public.trx_audit_log
  FOR SELECT
  TO authenticated
  USING (org_id = public.trx_current_org_id());

DROP POLICY IF EXISTS "trx_audit_log_insert_org" ON public.trx_audit_log;
CREATE POLICY "trx_audit_log_insert_org"
  ON public.trx_audit_log
  FOR INSERT
  TO authenticated
  WITH CHECK (org_id = public.trx_current_org_id());

COMMIT;
