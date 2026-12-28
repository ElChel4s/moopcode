-- =============================================================================
-- MOOPCODE CONTROL PLANE :: MIGRACIÓN /quoter (Copiloto IA y Estado de Chat)
-- Tabla objetivo: public.quotes_history
-- Idempotente y protegida con public.is_factory_admin()
-- =============================================================================

BEGIN;

-- 1. Columnas adicionales para el estado completo de conversación y propuesta
ALTER TABLE public.quotes_history
  ADD COLUMN IF NOT EXISTS quote_code text,
  ADD COLUMN IF NOT EXISTS messages_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS proposal_state_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- 2. Respaldo de código legible para filas históricas sin quote_code
UPDATE public.quotes_history
SET quote_code = 'PROP-' || to_char(COALESCE(created_at, now()), 'YYYY') || '-' || upper(substring(id::text from 1 for 4))
WHERE quote_code IS NULL;

-- 3. Trigger para actualizar updated_at automáticamente
CREATE OR REPLACE FUNCTION public.touch_quotes_history_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_quotes_history_updated_at ON public.quotes_history;
CREATE TRIGGER trg_touch_quotes_history_updated_at
  BEFORE UPDATE ON public.quotes_history
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_quotes_history_updated_at();

-- 4. Índices para carga rápida de conversaciones recientes y búsqueda por código
CREATE INDEX IF NOT EXISTS idx_quotes_history_updated_at_desc
  ON public.quotes_history (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_quotes_history_quote_code
  ON public.quotes_history (quote_code);

-- 5. Asegurar RLS blindado exclusivamente para el Factory Admin
ALTER TABLE public.quotes_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Only Factory Admin" ON public.quotes_history;
CREATE POLICY "Only Factory Admin"
  ON public.quotes_history
  FOR ALL
  TO authenticated
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

COMMIT;
