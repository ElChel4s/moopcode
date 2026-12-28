-- =============================================================================
-- MOOPCODE CONTROL PLANE :: MIGRACIÓN public_quotes (Cotizaciones Web Pública)
-- Almacena únicamente datos estructurados en JSONB (sin archivos PDF binarios).
-- Idempotente y protegida con public.is_factory_admin()
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Tabla principal de cotizaciones recibidas desde la web pública
CREATE TABLE IF NOT EXISTS public.public_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposal_code text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'NUEVA'
    CHECK (status IN ('NUEVA', 'REVISADA', 'CONTACTADA', 'CONVERTIDA', 'DESCARTADA')),
  company_name text NOT NULL,
  contact_name text NOT NULL,
  phone text NOT NULL,
  email text NULL,
  notes text NULL,
  selected_package text NULL
    CHECK (selected_package IS NULL OR selected_package IN ('BASICA', 'RECOMENDADA', 'COMPLETA')),
  total_bs numeric NULL
    CHECK (total_bs IS NULL OR total_bs >= 0),
  quote_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Trigger automático para updated_at
CREATE OR REPLACE FUNCTION public.touch_public_quotes_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_public_quotes_updated_at ON public.public_quotes;
CREATE TRIGGER trg_touch_public_quotes_updated_at
  BEFORE UPDATE ON public.public_quotes
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_public_quotes_updated_at();

-- 3. Índices para bandeja ordenada por fecha y filtro/contador por estado
CREATE INDEX IF NOT EXISTS idx_public_quotes_created_at_desc
  ON public.public_quotes (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_public_quotes_status_created_at
  ON public.public_quotes (status, created_at DESC);

-- 4. Row Level Security: solo Factory Admin autenticado.
-- Las inserciones desde la web pública pasan únicamente por POST /api/public/quotes
-- (con validación Zod, rate limit y Service Role exclusivamente en servidor).
ALTER TABLE public.public_quotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Only Factory Admin" ON public.public_quotes;
CREATE POLICY "Only Factory Admin"
  ON public.public_quotes
  FOR ALL
  TO authenticated
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

COMMIT;
