-- =============================================================================
-- MOOPCODE MODULE :: trx-core v1.0.0
-- Archivo: 002_rpc.sql
-- Funciones PostgreSQL atómicas con SELECT ... FOR UPDATE, idempotencia,
-- recálculo exacto en NUMERIC(14,2) y registro en trx_audit_log.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- 1. trx_next_order_code — Numeración secuencial atómica (TRX-2026-0001)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trx_next_order_code(
  p_org_id uuid,
  p_prefix text DEFAULT 'TRX'
)
RETURNS text
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_year integer := EXTRACT(YEAR FROM now())::integer;
  v_prefix text := upper(COALESCE(NULLIF(trim(p_prefix), ''), 'TRX'));
  v_next bigint;
BEGIN
  INSERT INTO public.trx_sequences (org_id, year, prefix, last_value)
  VALUES (p_org_id, v_year, v_prefix, 0)
  ON CONFLICT (org_id, year, prefix) DO NOTHING;

  SELECT last_value + 1
    INTO v_next
    FROM public.trx_sequences
   WHERE org_id = p_org_id
     AND year = v_year
     AND prefix = v_prefix
   FOR UPDATE;

  UPDATE public.trx_sequences
     SET last_value = v_next,
         updated_at = now()
   WHERE org_id = p_org_id
     AND year = v_year
     AND prefix = v_prefix;

  RETURN v_prefix || '-' || v_year::text || '-' || lpad(v_next::text, 4, '0');
END;
$$;

-- -----------------------------------------------------------------------------
-- 2. trx_register_payment — Cobro / abono / egreso / reembolso con idempotencia
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trx_register_payment(
  p_org_id uuid,
  p_account_id uuid,
  p_direction text,
  p_method text,
  p_amount numeric(14,2),
  p_actor_id uuid,
  p_idempotency_key text,
  p_order_id uuid DEFAULT NULL,
  p_session_id uuid DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_reference_payment_id uuid DEFAULT NULL,
  p_currency text DEFAULT NULL,
  p_reference_code text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_existing public.trx_payments%ROWTYPE;
  v_config public.trx_config%ROWTYPE;
  v_account public.trx_accounts%ROWTYPE;
  v_order public.trx_orders%ROWTYPE;
  v_session public.trx_cash_sessions%ROWTYPE;
  v_payment public.trx_payments%ROWTYPE;
  v_currency text;
  v_resolved_session_id uuid := p_session_id;
  v_paid numeric(14,2);
  v_balance numeric(14,2);
  v_status text;
  v_order_json jsonb := NULL;
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'El monto del pago debe ser mayor a 0.';
  END IF;

  IF p_direction NOT IN ('IN', 'OUT') THEN
    RAISE EXCEPTION 'Dirección inválida: %', p_direction;
  END IF;

  IF p_method NOT IN ('CASH', 'QR', 'TRANSFER', 'CARD') THEN
    RAISE EXCEPTION 'Método de pago inválido: %', p_method;
  END IF;

  -- Idempotencia
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT *
      INTO v_existing
      FROM public.trx_payments
     WHERE org_id = p_org_id
       AND idempotency_key = trim(p_idempotency_key);

    IF FOUND THEN
      IF v_existing.order_id IS NOT NULL THEN
        SELECT to_jsonb(o.*)
          INTO v_order_json
          FROM public.trx_orders o
         WHERE o.id = v_existing.order_id;
      END IF;
      RETURN jsonb_build_object(
        'payment', to_jsonb(v_existing),
        'order', v_order_json,
        'replayed_from_idempotency', true
      );
    END IF;
  END IF;

  -- Configuración (fallback a defaults seguros si no existe fila)
  SELECT *
    INTO v_config
    FROM public.trx_config
   WHERE org_id = p_org_id;

  v_currency := COALESCE(NULLIF(trim(p_currency), ''), v_config.default_currency, 'BOB');

  -- Bloquear cuenta para actualizar saldo sin condiciones de carrera
  SELECT *
    INTO v_account
    FROM public.trx_accounts
   WHERE id = p_account_id
     AND org_id = p_org_id
     AND is_active = true
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Cuenta no encontrada o inactiva: %', p_account_id;
  END IF;

  -- Resolver y validar sesión de caja
  IF v_resolved_session_id IS NOT NULL THEN
    SELECT *
      INTO v_session
      FROM public.trx_cash_sessions
     WHERE id = v_resolved_session_id
       AND org_id = p_org_id
       AND account_id = p_account_id
     FOR UPDATE;

    IF NOT FOUND OR v_session.status <> 'OPEN' THEN
      RAISE EXCEPTION 'La sesión de caja indicada no existe o no está abierta.';
    END IF;
  ELSIF COALESCE(v_config.require_open_session, false) THEN
    SELECT *
      INTO v_session
      FROM public.trx_cash_sessions
     WHERE org_id = p_org_id
       AND account_id = p_account_id
       AND status = 'OPEN'
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Se requiere una sesión de caja abierta para registrar movimientos en esta cuenta.';
    END IF;
    v_resolved_session_id := v_session.id;
  END IF;

  -- Validar pago origen en reembolsos
  IF p_reference_payment_id IS NOT NULL THEN
    PERFORM 1
      FROM public.trx_payments
     WHERE id = p_reference_payment_id
       AND org_id = p_org_id
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'El pago de referencia no existe en esta organización.';
    END IF;
  END IF;

  -- Bloquear orden si aplica
  IF p_order_id IS NOT NULL THEN
    SELECT *
      INTO v_order
      FROM public.trx_orders
     WHERE id = p_order_id
       AND org_id = p_org_id
     FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Orden no encontrada: %', p_order_id;
    END IF;

    IF v_order.payment_status = 'VOIDED' THEN
      RAISE EXCEPTION 'No se pueden registrar pagos sobre una orden anulada.';
    END IF;

    IF p_direction = 'IN' AND p_amount > v_order.balance_due THEN
      RAISE EXCEPTION 'El monto (%) excede el saldo pendiente (%).', p_amount, v_order.balance_due;
    END IF;

    IF p_direction = 'IN'
       AND NOT COALESCE(v_config.allow_partial_payments, true)
       AND p_amount < v_order.balance_due THEN
      RAISE EXCEPTION 'La configuración actual no permite pagos parciales.';
    END IF;
  END IF;

  -- Insertar movimiento real
  INSERT INTO public.trx_payments (
    org_id,
    order_id,
    account_id,
    session_id,
    category_id,
    reference_payment_id,
    direction,
    method,
    amount,
    currency,
    status,
    reference_code,
    notes,
    idempotency_key,
    created_by
  )
  VALUES (
    p_org_id,
    p_order_id,
    p_account_id,
    v_resolved_session_id,
    p_category_id,
    p_reference_payment_id,
    p_direction,
    p_method,
    round(p_amount, 2),
    v_currency,
    'POSTED',
    NULLIF(trim(p_reference_code), ''),
    NULLIF(trim(p_notes), ''),
    NULLIF(trim(p_idempotency_key), ''),
    p_actor_id
  )
  RETURNING * INTO v_payment;

  -- Actualizar saldo de la cuenta
  UPDATE public.trx_accounts
     SET current_balance = CASE
           WHEN p_direction = 'IN' THEN current_balance + round(p_amount, 2)
           ELSE current_balance - round(p_amount, 2)
         END,
         updated_at = now()
   WHERE id = p_account_id;

  -- Recalcular orden si aplica (neto = IN POSTED - OUT POSTED)
  IF p_order_id IS NOT NULL THEN
    SELECT GREATEST(
             0.00,
             COALESCE(SUM(CASE WHEN direction = 'IN' THEN amount ELSE -amount END), 0.00)
           )::numeric(14,2)
      INTO v_paid
      FROM public.trx_payments
     WHERE order_id = p_order_id
       AND status = 'POSTED';

    v_balance := GREATEST(0.00, v_order.total_amount - v_paid)::numeric(14,2);
    v_status := CASE
      WHEN v_balance = 0.00 AND v_order.total_amount > 0 THEN 'PAID'
      WHEN v_paid > 0.00 THEN 'PARTIAL'
      ELSE 'PENDING'
    END;

    UPDATE public.trx_orders
       SET paid_amount = v_paid,
           balance_due = v_balance,
           payment_status = v_status,
           updated_at = now()
     WHERE id = p_order_id
    RETURNING * INTO v_order;

    v_order_json := to_jsonb(v_order);
  END IF;

  INSERT INTO public.trx_audit_log (
    org_id, entity_type, entity_id, action, actor_id, before_data, after_data
  )
  VALUES (
    p_org_id,
    'trx_payments',
    v_payment.id,
    'PAYMENT_CREATED',
    p_actor_id,
    NULL,
    to_jsonb(v_payment)
  );

  RETURN jsonb_build_object(
    'payment', to_jsonb(v_payment),
    'order', v_order_json,
    'replayed_from_idempotency', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 3. trx_create_order_with_payments — Orden + ítems + pagos mixtos iniciales
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trx_create_order_with_payments(
  p_org_id uuid,
  p_actor_id uuid,
  p_idempotency_key text,
  p_items jsonb,
  p_initial_payments jsonb DEFAULT '[]'::jsonb,
  p_customer_name text DEFAULT NULL,
  p_customer_ref_id uuid DEFAULT NULL,
  p_seller_id uuid DEFAULT NULL,
  p_category_id uuid DEFAULT NULL,
  p_currency text DEFAULT NULL,
  p_due_date date DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_existing public.trx_orders%ROWTYPE;
  v_config public.trx_config%ROWTYPE;
  v_order public.trx_orders%ROWTYPE;
  v_item jsonb;
  v_pay jsonb;
  v_qty numeric(14,2);
  v_unit_price numeric(14,2);
  v_disc numeric(14,2);
  v_tax_rate numeric(6,2);
  v_line_base numeric(14,2);
  v_line_tax numeric(14,2);
  v_line_total numeric(14,2);
  v_subtotal numeric(14,2) := 0.00;
  v_discount_total numeric(14,2) := 0.00;
  v_tax_total numeric(14,2) := 0.00;
  v_total_amount numeric(14,2) := 0.00;
  v_code text;
  v_currency text;
  v_prefix text;
  v_items_out jsonb := '[]'::jsonb;
  v_payments_out jsonb := '[]'::jsonb;
  v_inserted_item public.trx_order_items%ROWTYPE;
  v_pay_result jsonb;
  v_pay_idx integer := 0;
  v_pay_idem text;
BEGIN
  IF p_items IS NULL OR jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'La orden debe contener al menos un ítem.';
  END IF;

  -- Idempotencia
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT *
      INTO v_existing
      FROM public.trx_orders
     WHERE org_id = p_org_id
       AND idempotency_key = trim(p_idempotency_key);

    IF FOUND THEN
      SELECT COALESCE(jsonb_agg(to_jsonb(i.*) ORDER BY i.created_at), '[]'::jsonb)
        INTO v_items_out
        FROM public.trx_order_items i
       WHERE i.order_id = v_existing.id;

      SELECT COALESCE(jsonb_agg(to_jsonb(p.*) ORDER BY p.created_at), '[]'::jsonb)
        INTO v_payments_out
        FROM public.trx_payments p
       WHERE p.order_id = v_existing.id;

      RETURN jsonb_build_object(
        'order', to_jsonb(v_existing),
        'items', v_items_out,
        'payments', v_payments_out,
        'replayed_from_idempotency', true
      );
    END IF;
  END IF;

  SELECT *
    INTO v_config
    FROM public.trx_config
   WHERE org_id = p_org_id;

  v_currency := COALESCE(NULLIF(trim(p_currency), ''), v_config.default_currency, 'BOB');
  v_prefix := COALESCE(NULLIF(trim(v_config.order_code_prefix), ''), 'TRX');

  -- Calcular totales autoritativos desde p_items
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := round((v_item ->> 'quantity')::numeric, 2);
    v_unit_price := round((v_item ->> 'unit_price')::numeric, 2);
    v_disc := round(COALESCE((v_item ->> 'discount_amount')::numeric, 0.00), 2);
    v_tax_rate := CASE
      WHEN COALESCE(v_config.enable_tax, false) THEN
        round(COALESCE((v_item ->> 'tax_rate')::numeric, v_config.default_tax_rate, 0.00), 2)
      ELSE 0.00
    END;

    IF v_qty <= 0 OR v_unit_price < 0 OR v_disc < 0 THEN
      RAISE EXCEPTION 'Valores numéricos inválidos en ítem de orden.';
    END IF;

    v_line_base := GREATEST(0.00, (v_qty * v_unit_price) - v_disc)::numeric(14,2);
    v_line_tax := round(v_line_base * (v_tax_rate / 100.0), 2);

    v_subtotal := v_subtotal + round(v_qty * v_unit_price, 2);
    v_discount_total := v_discount_total + v_disc;
    v_tax_total := v_tax_total + v_line_tax;
  END LOOP;

  v_total_amount := GREATEST(0.00, v_subtotal - v_discount_total + v_tax_total)::numeric(14,2);
  v_code := public.trx_next_order_code(p_org_id, v_prefix);

  -- Crear cabecera
  INSERT INTO public.trx_orders (
    org_id,
    code,
    customer_name,
    customer_ref_id,
    seller_id,
    category_id,
    currency,
    subtotal,
    discount_total,
    tax_total,
    total_amount,
    paid_amount,
    balance_due,
    payment_status,
    due_date,
    notes,
    metadata,
    idempotency_key,
    created_by
  )
  VALUES (
    p_org_id,
    v_code,
    NULLIF(trim(p_customer_name), ''),
    p_customer_ref_id,
    p_seller_id,
    p_category_id,
    v_currency,
    v_subtotal,
    v_discount_total,
    v_tax_total,
    v_total_amount,
    0.00,
    v_total_amount,
    'PENDING',
    p_due_date,
    NULLIF(trim(p_notes), ''),
    COALESCE(p_metadata, '{}'::jsonb),
    NULLIF(trim(p_idempotency_key), ''),
    p_actor_id
  )
  RETURNING * INTO v_order;

  -- Insertar líneas
  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items)
  LOOP
    v_qty := round((v_item ->> 'quantity')::numeric, 2);
    v_unit_price := round((v_item ->> 'unit_price')::numeric, 2);
    v_disc := round(COALESCE((v_item ->> 'discount_amount')::numeric, 0.00), 2);
    v_tax_rate := CASE
      WHEN COALESCE(v_config.enable_tax, false) THEN
        round(COALESCE((v_item ->> 'tax_rate')::numeric, v_config.default_tax_rate, 0.00), 2)
      ELSE 0.00
    END;
    v_line_base := GREATEST(0.00, (v_qty * v_unit_price) - v_disc)::numeric(14,2);
    v_line_tax := round(v_line_base * (v_tax_rate / 100.0), 2);
    v_line_total := (v_line_base + v_line_tax)::numeric(14,2);

    INSERT INTO public.trx_order_items (
      org_id,
      order_id,
      item_ref_id,
      description,
      quantity,
      unit_price,
      discount_amount,
      tax_rate,
      tax_amount,
      line_total,
      metadata
    )
    VALUES (
      p_org_id,
      v_order.id,
      NULLIF(v_item ->> 'item_ref_id', '')::uuid,
      trim(v_item ->> 'description'),
      v_qty,
      v_unit_price,
      v_disc,
      v_tax_rate,
      v_line_tax,
      v_line_total,
      COALESCE(v_item -> 'metadata', '{}'::jsonb)
    )
    RETURNING * INTO v_inserted_item;

    v_items_out := v_items_out || jsonb_build_array(to_jsonb(v_inserted_item));
  END LOOP;

  -- Procesar pagos iniciales (soporta pago mixto)
  IF p_initial_payments IS NOT NULL
     AND jsonb_typeof(p_initial_payments) = 'array'
     AND jsonb_array_length(p_initial_payments) > 0 THEN
    FOR v_pay IN SELECT value FROM jsonb_array_elements(p_initial_payments)
    LOOP
      v_pay_idx := v_pay_idx + 1;
      v_pay_idem := COALESCE(
        NULLIF(trim(v_pay ->> 'idempotency_key'), ''),
        CASE
          WHEN p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0
            THEN trim(p_idempotency_key) || ':p' || v_pay_idx::text
          ELSE NULL
        END
      );

      v_pay_result := public.trx_register_payment(
        p_org_id => p_org_id,
        p_account_id => (v_pay ->> 'account_id')::uuid,
        p_direction => 'IN',
        p_method => v_pay ->> 'method',
        p_amount => round((v_pay ->> 'amount')::numeric, 2),
        p_actor_id => p_actor_id,
        p_idempotency_key => v_pay_idem,
        p_order_id => v_order.id,
        p_session_id => NULLIF(v_pay ->> 'session_id', '')::uuid,
        p_category_id => p_category_id,
        p_reference_payment_id => NULL,
        p_currency => v_currency,
        p_reference_code => v_pay ->> 'reference_code',
        p_notes => v_pay ->> 'notes'
      );

      v_payments_out := v_payments_out || jsonb_build_array(v_pay_result -> 'payment');
    END LOOP;

    SELECT * INTO v_order FROM public.trx_orders WHERE id = v_order.id;
  END IF;

  INSERT INTO public.trx_audit_log (
    org_id, entity_type, entity_id, action, actor_id, before_data, after_data
  )
  VALUES (
    p_org_id,
    'trx_orders',
    v_order.id,
    'ORDER_CREATED',
    p_actor_id,
    NULL,
    to_jsonb(v_order)
  );

  RETURN jsonb_build_object(
    'order', to_jsonb(v_order),
    'items', v_items_out,
    'payments', v_payments_out,
    'replayed_from_idempotency', false
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 4. trx_void_payment — Soft-void con motivo obligatorio y recálculo atómico
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trx_void_payment(
  p_payment_id uuid,
  p_reason text,
  p_actor_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_payment public.trx_payments%ROWTYPE;
  v_before jsonb;
  v_config public.trx_config%ROWTYPE;
  v_session public.trx_cash_sessions%ROWTYPE;
  v_order public.trx_orders%ROWTYPE;
  v_paid numeric(14,2);
  v_balance numeric(14,2);
  v_status text;
  v_order_json jsonb := NULL;
BEGIN
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 THEN
    RAISE EXCEPTION 'Debes proporcionar un motivo válido para anular el pago.';
  END IF;

  SELECT *
    INTO v_payment
    FROM public.trx_payments
   WHERE id = p_payment_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pago no encontrado: %', p_payment_id;
  END IF;

  IF v_payment.status = 'VOIDED' THEN
    RAISE EXCEPTION 'El pago ya fue anulado previamente.';
  END IF;

  SELECT *
    INTO v_config
    FROM public.trx_config
   WHERE org_id = v_payment.org_id;

  IF v_payment.session_id IS NOT NULL THEN
    SELECT *
      INTO v_session
      FROM public.trx_cash_sessions
     WHERE id = v_payment.session_id
     FOR UPDATE;

    IF FOUND
       AND v_session.status = 'CLOSED'
       AND NOT COALESCE(v_config.allow_void_after_close, false) THEN
      RAISE EXCEPTION 'No se permite anular pagos de una sesión de caja cerrada.';
    END IF;
  END IF;

  v_before := to_jsonb(v_payment);

  -- Revertir impacto en saldo de cuenta (bloqueo FOR UPDATE)
  PERFORM 1
    FROM public.trx_accounts
   WHERE id = v_payment.account_id
   FOR UPDATE;

  UPDATE public.trx_accounts
     SET current_balance = CASE
           WHEN v_payment.direction = 'IN' THEN current_balance - v_payment.amount
           ELSE current_balance + v_payment.amount
         END,
         updated_at = now()
   WHERE id = v_payment.account_id;

  -- Soft-void del pago
  UPDATE public.trx_payments
     SET status = 'VOIDED',
         void_reason = trim(p_reason),
         voided_at = now(),
         voided_by = p_actor_id,
         updated_at = now()
   WHERE id = v_payment.id
  RETURNING * INTO v_payment;

  -- Recalcular orden asociada si existe
  IF v_payment.order_id IS NOT NULL THEN
    SELECT *
      INTO v_order
      FROM public.trx_orders
     WHERE id = v_payment.order_id
     FOR UPDATE;

    IF FOUND AND v_order.payment_status <> 'VOIDED' THEN
      SELECT GREATEST(
               0.00,
               COALESCE(SUM(CASE WHEN direction = 'IN' THEN amount ELSE -amount END), 0.00)
             )::numeric(14,2)
        INTO v_paid
        FROM public.trx_payments
       WHERE order_id = v_order.id
         AND status = 'POSTED';

      v_balance := GREATEST(0.00, v_order.total_amount - v_paid)::numeric(14,2);
      v_status := CASE
        WHEN v_balance = 0.00 AND v_order.total_amount > 0 THEN 'PAID'
        WHEN v_paid > 0.00 THEN 'PARTIAL'
        ELSE 'PENDING'
      END;

      UPDATE public.trx_orders
         SET paid_amount = v_paid,
             balance_due = v_balance,
             payment_status = v_status,
             updated_at = now()
       WHERE id = v_order.id
      RETURNING * INTO v_order;

      v_order_json := to_jsonb(v_order);
    END IF;
  END IF;

  INSERT INTO public.trx_audit_log (
    org_id, entity_type, entity_id, action, actor_id, reason, before_data, after_data
  )
  VALUES (
    v_payment.org_id,
    'trx_payments',
    v_payment.id,
    'PAYMENT_VOIDED',
    p_actor_id,
    trim(p_reason),
    v_before,
    to_jsonb(v_payment)
  );

  RETURN jsonb_build_object(
    'payment', to_jsonb(v_payment),
    'order', v_order_json
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 5. trx_transfer_between_accounts — Transferencia interna atómica (sin deadlocks)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trx_transfer_between_accounts(
  p_org_id uuid,
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount numeric(14,2),
  p_actor_id uuid,
  p_idempotency_key text,
  p_from_session_id uuid DEFAULT NULL,
  p_to_session_id uuid DEFAULT NULL,
  p_currency text DEFAULT NULL,
  p_reference_code text DEFAULT NULL,
  p_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_existing public.trx_transfers%ROWTYPE;
  v_first_id uuid;
  v_second_id uuid;
  v_from_acc public.trx_accounts%ROWTYPE;
  v_to_acc public.trx_accounts%ROWTYPE;
  v_transfer public.trx_transfers%ROWTYPE;
  v_currency text;
  v_amount numeric(14,2) := round(p_amount, 2);
BEGIN
  IF p_from_account_id = p_to_account_id THEN
    RAISE EXCEPTION 'La cuenta origen y destino deben ser distintas.';
  END IF;

  IF v_amount IS NULL OR v_amount <= 0 THEN
    RAISE EXCEPTION 'El monto a transferir debe ser mayor a 0.';
  END IF;

  -- Idempotencia
  IF p_idempotency_key IS NOT NULL AND length(trim(p_idempotency_key)) > 0 THEN
    SELECT *
      INTO v_existing
      FROM public.trx_transfers
     WHERE org_id = p_org_id
       AND idempotency_key = trim(p_idempotency_key);

    IF FOUND THEN
      SELECT * INTO v_from_acc FROM public.trx_accounts WHERE id = v_existing.from_account_id;
      SELECT * INTO v_to_acc FROM public.trx_accounts WHERE id = v_existing.to_account_id;
      RETURN jsonb_build_object(
        'transfer', to_jsonb(v_existing),
        'from_account_balance', v_from_acc.current_balance,
        'to_account_balance', v_to_acc.current_balance,
        'replayed_from_idempotency', true
      );
    END IF;
  END IF;

  -- Bloqueo en orden determinista de UUID para prevenir deadlocks
  v_first_id := LEAST(p_from_account_id, p_to_account_id);
  v_second_id := GREATEST(p_from_account_id, p_to_account_id);

  PERFORM id
    FROM public.trx_accounts
   WHERE id IN (v_first_id, v_second_id)
     AND org_id = p_org_id
     AND is_active = true
   ORDER BY id
   FOR UPDATE;

  SELECT *
    INTO v_from_acc
    FROM public.trx_accounts
   WHERE id = p_from_account_id
     AND org_id = p_org_id
     AND is_active = true;

  SELECT *
    INTO v_to_acc
    FROM public.trx_accounts
   WHERE id = p_to_account_id
     AND org_id = p_org_id
     AND is_active = true;

  IF v_from_acc.id IS NULL OR v_to_acc.id IS NULL THEN
    RAISE EXCEPTION 'Ambas cuentas deben existir, estar activas y pertenecer a la misma organización.';
  END IF;

  v_currency := COALESCE(NULLIF(trim(p_currency), ''), v_from_acc.currency, 'BOB');

  UPDATE public.trx_accounts
     SET current_balance = current_balance - v_amount,
         updated_at = now()
   WHERE id = p_from_account_id
  RETURNING * INTO v_from_acc;

  UPDATE public.trx_accounts
     SET current_balance = current_balance + v_amount,
         updated_at = now()
   WHERE id = p_to_account_id
  RETURNING * INTO v_to_acc;

  INSERT INTO public.trx_transfers (
    org_id,
    from_account_id,
    to_account_id,
    from_session_id,
    to_session_id,
    amount,
    currency,
    reference_code,
    notes,
    idempotency_key,
    created_by
  )
  VALUES (
    p_org_id,
    p_from_account_id,
    p_to_account_id,
    p_from_session_id,
    p_to_session_id,
    v_amount,
    v_currency,
    NULLIF(trim(p_reference_code), ''),
    NULLIF(trim(p_notes), ''),
    NULLIF(trim(p_idempotency_key), ''),
    p_actor_id
  )
  RETURNING * INTO v_transfer;

  INSERT INTO public.trx_audit_log (
    org_id, entity_type, entity_id, action, actor_id, before_data, after_data
  )
  VALUES (
    p_org_id,
    'trx_transfers',
    v_transfer.id,
    'TRANSFER_CREATED',
    p_actor_id,
    NULL,
    to_jsonb(v_transfer)
  );

  RETURN jsonb_build_object(
    'transfer', to_jsonb(v_transfer),
    'from_account_balance', v_from_acc.current_balance,
    'to_account_balance', v_to_acc.current_balance,
    'replayed_from_idempotency', false
  );
END;
$$;

COMMIT;
