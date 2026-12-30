-- =============================================================================
-- MOOPCODE MODULE :: trx-core v1.0.0
-- Archivo: 001_schema.sql
-- Esquema transaccional PostgreSQL / Supabase con NUMERIC(14,2) (cero FLOAT).
-- Idempotente y sincronizado 1:1 con src/modules/trx-core/domain/types.ts.
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Helper genérico para updated_at
CREATE OR REPLACE FUNCTION public.trx_touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- Helper para inmutabilidad de bitácora
CREATE OR REPLACE FUNCTION public.trx_prevent_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'trx_audit_log es inmutable: no se permiten UPDATE ni DELETE.';
END;
$$;

-- -----------------------------------------------------------------------------
-- 1. trx_config — Configuración operativa por organización
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_config (
  org_id uuid PRIMARY KEY,
  allow_partial_payments boolean NOT NULL DEFAULT true,
  require_open_session boolean NOT NULL DEFAULT false,
  allow_void_after_close boolean NOT NULL DEFAULT false,
  enable_seller_tracking boolean NOT NULL DEFAULT true,
  enable_tax boolean NOT NULL DEFAULT false,
  default_tax_rate numeric(6,2) NOT NULL DEFAULT 0.00
    CHECK (default_tax_rate >= 0 AND default_tax_rate <= 100),
  default_currency text NOT NULL DEFAULT 'BOB'
    CHECK (default_currency IN ('BOB', 'USD', 'PEN', 'CLP', 'ARS', 'MXN', 'COP', 'EUR')),
  order_code_prefix text NOT NULL DEFAULT 'TRX'
    CHECK (length(trim(order_code_prefix)) BETWEEN 2 AND 10),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_trx_config_updated_at ON public.trx_config;
CREATE TRIGGER trg_trx_config_updated_at
  BEFORE UPDATE ON public.trx_config
  FOR EACH ROW
  EXECUTE FUNCTION public.trx_touch_updated_at();

-- -----------------------------------------------------------------------------
-- 2. trx_sequences — Numeración secuencial atómica por org_id y año
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_sequences (
  org_id uuid NOT NULL,
  year integer NOT NULL CHECK (year >= 2020 AND year <= 2100),
  prefix text NOT NULL DEFAULT 'TRX',
  last_value bigint NOT NULL DEFAULT 0 CHECK (last_value >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, year, prefix)
);

-- -----------------------------------------------------------------------------
-- 3. trx_accounts — Cajas, bancos, QR y billeteras
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  name text NOT NULL CHECK (length(trim(name)) > 0),
  type text NOT NULL CHECK (type IN ('CASH', 'BANK', 'QR', 'WALLET')),
  currency text NOT NULL DEFAULT 'BOB'
    CHECK (currency IN ('BOB', 'USD', 'PEN', 'CLP', 'ARS', 'MXN', 'COP', 'EUR')),
  opening_balance numeric(14,2) NOT NULL DEFAULT 0.00,
  current_balance numeric(14,2) NOT NULL DEFAULT 0.00,
  is_active boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trx_accounts_org_active
  ON public.trx_accounts (org_id, is_active);

CREATE INDEX IF NOT EXISTS idx_trx_accounts_org_created
  ON public.trx_accounts (org_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_trx_accounts_updated_at ON public.trx_accounts;
CREATE TRIGGER trg_trx_accounts_updated_at
  BEFORE UPDATE ON public.trx_accounts
  FOR EACH ROW
  EXECUTE FUNCTION public.trx_touch_updated_at();

-- -----------------------------------------------------------------------------
-- 4. trx_categories — Categorías dinámicas de ingreso / egreso
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('INCOME', 'EXPENSE')),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  description text NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trx_categories_org_kind_name
  ON public.trx_categories (org_id, kind, lower(trim(name)));

CREATE INDEX IF NOT EXISTS idx_trx_categories_org_created
  ON public.trx_categories (org_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_trx_categories_updated_at ON public.trx_categories;
CREATE TRIGGER trg_trx_categories_updated_at
  BEFORE UPDATE ON public.trx_categories
  FOR EACH ROW
  EXECUTE FUNCTION public.trx_touch_updated_at();

-- -----------------------------------------------------------------------------
-- 5. trx_cash_sessions — Apertura / cierre y arqueo de caja
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_cash_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  account_id uuid NOT NULL REFERENCES public.trx_accounts(id) ON DELETE RESTRICT,
  opened_by uuid NOT NULL,
  closed_by uuid NULL,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
  opening_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (opening_amount >= 0),
  expected_amount numeric(14,2) NULL,
  counted_amount numeric(14,2) NULL CHECK (counted_amount IS NULL OR counted_amount >= 0),
  difference_amount numeric(14,2) NULL,
  notes text NULL,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_trx_cash_sessions_closed_fields
    CHECK (status = 'OPEN' OR (closed_at IS NOT NULL AND closed_by IS NOT NULL))
);

-- Impide 2 cajas OPEN simultáneas en la misma account_id
CREATE UNIQUE INDEX IF NOT EXISTS idx_trx_cash_sessions_one_open_per_account
  ON public.trx_cash_sessions (account_id)
  WHERE status = 'OPEN';

CREATE INDEX IF NOT EXISTS idx_trx_cash_sessions_org_created
  ON public.trx_cash_sessions (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trx_cash_sessions_org_status
  ON public.trx_cash_sessions (org_id, status);

DROP TRIGGER IF EXISTS trg_trx_cash_sessions_updated_at ON public.trx_cash_sessions;
CREATE TRIGGER trg_trx_cash_sessions_updated_at
  BEFORE UPDATE ON public.trx_cash_sessions
  FOR EACH ROW
  EXECUTE FUNCTION public.trx_touch_updated_at();

-- -----------------------------------------------------------------------------
-- 6. trx_orders — Cabecera de pedidos, ventas u obligaciones
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  code text NOT NULL,
  customer_name text NULL,
  customer_ref_id uuid NULL,
  seller_id uuid NULL,
  category_id uuid NULL REFERENCES public.trx_categories(id) ON DELETE SET NULL,
  currency text NOT NULL DEFAULT 'BOB'
    CHECK (currency IN ('BOB', 'USD', 'PEN', 'CLP', 'ARS', 'MXN', 'COP', 'EUR')),
  subtotal numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (subtotal >= 0),
  discount_total numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (discount_total >= 0),
  tax_total numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (tax_total >= 0),
  total_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (total_amount >= 0),
  paid_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (paid_amount >= 0),
  balance_due numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (balance_due >= 0),
  payment_status text NOT NULL DEFAULT 'PENDING'
    CHECK (payment_status IN ('PENDING', 'PARTIAL', 'PAID', 'VOIDED')),
  due_date date NULL,
  notes text NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text NULL,
  void_reason text NULL,
  voided_at timestamptz NULL,
  voided_by uuid NULL,
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trx_orders_org_code
  ON public.trx_orders (org_id, code);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trx_orders_org_idempotency
  ON public.trx_orders (org_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trx_orders_org_created
  ON public.trx_orders (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trx_orders_org_payment_status
  ON public.trx_orders (org_id, payment_status, due_date);

DROP TRIGGER IF EXISTS trg_trx_orders_updated_at ON public.trx_orders;
CREATE TRIGGER trg_trx_orders_updated_at
  BEFORE UPDATE ON public.trx_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.trx_touch_updated_at();

-- -----------------------------------------------------------------------------
-- 7. trx_order_items — Ítems de orden (item_ref_id nullable para inv-stock)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_order_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  order_id uuid NOT NULL REFERENCES public.trx_orders(id) ON DELETE CASCADE,
  item_ref_id uuid NULL,
  description text NOT NULL CHECK (length(trim(description)) > 0),
  quantity numeric(14,2) NOT NULL CHECK (quantity > 0),
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  discount_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (discount_amount >= 0),
  tax_rate numeric(6,2) NOT NULL DEFAULT 0.00 CHECK (tax_rate >= 0 AND tax_rate <= 100),
  tax_amount numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (tax_amount >= 0),
  line_total numeric(14,2) NOT NULL DEFAULT 0.00 CHECK (line_total >= 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trx_order_items_org_id
  ON public.trx_order_items (org_id);

CREATE INDEX IF NOT EXISTS idx_trx_order_items_order_id
  ON public.trx_order_items (order_id);

CREATE INDEX IF NOT EXISTS idx_trx_order_items_created
  ON public.trx_order_items (created_at DESC);

-- -----------------------------------------------------------------------------
-- 8. trx_payments — Movimientos monetarios reales IN / OUT
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  order_id uuid NULL REFERENCES public.trx_orders(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES public.trx_accounts(id) ON DELETE RESTRICT,
  session_id uuid NULL REFERENCES public.trx_cash_sessions(id) ON DELETE RESTRICT,
  category_id uuid NULL REFERENCES public.trx_categories(id) ON DELETE SET NULL,
  reference_payment_id uuid NULL REFERENCES public.trx_payments(id) ON DELETE RESTRICT,
  direction text NOT NULL CHECK (direction IN ('IN', 'OUT')),
  method text NOT NULL CHECK (method IN ('CASH', 'QR', 'TRANSFER', 'CARD')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'BOB'
    CHECK (currency IN ('BOB', 'USD', 'PEN', 'CLP', 'ARS', 'MXN', 'COP', 'EUR')),
  status text NOT NULL DEFAULT 'POSTED' CHECK (status IN ('POSTED', 'VOIDED')),
  reference_code text NULL,
  notes text NULL,
  void_reason text NULL,
  voided_at timestamptz NULL,
  voided_by uuid NULL,
  idempotency_key text NULL,
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_trx_payments_void_reason
    CHECK (status = 'POSTED' OR (void_reason IS NOT NULL AND length(trim(void_reason)) > 0))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trx_payments_org_idempotency
  ON public.trx_payments (org_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trx_payments_org_created
  ON public.trx_payments (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trx_payments_order_id
  ON public.trx_payments (order_id)
  WHERE order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trx_payments_session_id
  ON public.trx_payments (session_id)
  WHERE session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trx_payments_account_status
  ON public.trx_payments (account_id, status);

DROP TRIGGER IF EXISTS trg_trx_payments_updated_at ON public.trx_payments;
CREATE TRIGGER trg_trx_payments_updated_at
  BEFORE UPDATE ON public.trx_payments
  FOR EACH ROW
  EXECUTE FUNCTION public.trx_touch_updated_at();

-- -----------------------------------------------------------------------------
-- 9. trx_transfers — Transferencias internas entre cuentas (no infla P&L)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  from_account_id uuid NOT NULL REFERENCES public.trx_accounts(id) ON DELETE RESTRICT,
  to_account_id uuid NOT NULL REFERENCES public.trx_accounts(id) ON DELETE RESTRICT,
  from_session_id uuid NULL REFERENCES public.trx_cash_sessions(id) ON DELETE RESTRICT,
  to_session_id uuid NULL REFERENCES public.trx_cash_sessions(id) ON DELETE RESTRICT,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'BOB'
    CHECK (currency IN ('BOB', 'USD', 'PEN', 'CLP', 'ARS', 'MXN', 'COP', 'EUR')),
  reference_code text NULL,
  notes text NULL,
  idempotency_key text NULL,
  created_by uuid NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_trx_transfers_distinct_accounts
    CHECK (from_account_id <> to_account_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_trx_transfers_org_idempotency
  ON public.trx_transfers (org_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trx_transfers_org_created
  ON public.trx_transfers (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trx_transfers_from_session
  ON public.trx_transfers (from_session_id)
  WHERE from_session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_trx_transfers_to_session
  ON public.trx_transfers (to_session_id)
  WHERE to_session_id IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 10. trx_audit_log — Bitácora inmutable de auditoría financiera
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trx_audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  entity_type text NOT NULL
    CHECK (entity_type IN (
      'trx_config',
      'trx_accounts',
      'trx_categories',
      'trx_cash_sessions',
      'trx_orders',
      'trx_payments',
      'trx_transfers'
    )),
  entity_id uuid NOT NULL,
  action text NOT NULL
    CHECK (action IN (
      'CONFIG_UPDATED',
      'ACCOUNT_CREATED',
      'ACCOUNT_UPDATED',
      'CATEGORY_CREATED',
      'CATEGORY_UPDATED',
      'SESSION_OPENED',
      'SESSION_CLOSED',
      'ORDER_CREATED',
      'ORDER_UPDATED',
      'ORDER_VOIDED',
      'PAYMENT_CREATED',
      'PAYMENT_VOIDED',
      'TRANSFER_CREATED'
    )),
  actor_id uuid NULL,
  reason text NULL,
  before_data jsonb NULL,
  after_data jsonb NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_trx_audit_log_org_created
  ON public.trx_audit_log (org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_trx_audit_log_entity
  ON public.trx_audit_log (entity_type, entity_id);

DROP TRIGGER IF EXISTS trg_trx_audit_log_immutable ON public.trx_audit_log;
CREATE TRIGGER trg_trx_audit_log_immutable
  BEFORE UPDATE OR DELETE ON public.trx_audit_log
  FOR EACH ROW
  EXECUTE FUNCTION public.trx_prevent_audit_mutation();

COMMIT;
