// =============================================================================
// MOOPCODE MODULE :: trx-core v1.0.0
// Validadores puros de dominio (sin Next.js, HTTP ni Supabase).
// =============================================================================

import { DEFAULT_TRX_CONFIG } from "../config";
import { calculateOrderTotals, roundMoney } from "./calculations";
import type {
  CreateOrderInput,
  RegisterPaymentInput,
  SessionStatus,
  TransferBetweenAccountsInput,
  TrxConfig,
  TrxOrder,
  TrxPayment,
} from "./types";

export type TrxValidationErrorCode =
  | "EMPTY_IDEMPOTENCY_KEY"
  | "ORDER_ITEMS_REQUIRED"
  | "INVALID_ITEM_DESCRIPTION"
  | "INVALID_ITEM_QUANTITY"
  | "INVALID_ITEM_PRICE"
  | "INVALID_ITEM_DISCOUNT"
  | "INVALID_ITEM_TAX_RATE"
  | "INVALID_GLOBAL_DISCOUNT"
  | "MISSING_ACCOUNT_ID"
  | "INVALID_PAYMENT_AMOUNT"
  | "INITIAL_PAYMENT_EXCEEDS_TOTAL"
  | "PARTIAL_PAYMENT_NOT_ALLOWED"
  | "OPEN_SESSION_REQUIRED"
  | "ORDER_VOIDED"
  | "OVERPAYMENT_NOT_ALLOWED"
  | "PAYMENT_ALREADY_VOIDED"
  | "INVALID_VOID_REASON"
  | "VOID_AFTER_CLOSE_NOT_ALLOWED"
  | "SAME_ACCOUNT_TRANSFER"
  | "INVALID_TRANSFER_AMOUNT"
  | "MISSING_SESSION_ID"
  | "INVALID_ACTUAL_BALANCE"
  | "NEGATIVE_ACTUAL_BALANCE";

export type ValidationResult =
  | { ok: true }
  | { ok: false; code: TrxValidationErrorCode; message: string };

export interface ValidateCreateOrderInput extends CreateOrderInput {
  globalDiscount?: number;
  sessionId?: string | null;
}

export type ValidateTransferInput = Pick<
  TransferBetweenAccountsInput,
  "fromAccountId" | "toAccountId" | "amount"
> & {
  idempotencyKey?: string;
};

export interface ValidateCloseSessionInput {
  sessionId?: string;
  actualBalance?: number;
  countedAmount?: number;
}

const VALID_OK: ValidationResult = { ok: true };

function fail(
  code: TrxValidationErrorCode,
  message: string
): ValidationResult {
  return { ok: false, code, message };
}

function isNonEmptyString(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Valida la creación de una orden (ítems, montos, idempotencia, pagos iniciales
 * y restricciones de sesión/pagos parciales definidas en `config`).
 */
export function validateCreateOrderInput(
  input: ValidateCreateOrderInput,
  config: TrxConfig = DEFAULT_TRX_CONFIG
): ValidationResult {
  if (!isNonEmptyString(input.idempotencyKey)) {
    return fail(
      "EMPTY_IDEMPOTENCY_KEY",
      "La clave de idempotencia es obligatoria para crear la orden."
    );
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    return fail(
      "ORDER_ITEMS_REQUIRED",
      "La orden debe contener al menos un ítem."
    );
  }

  for (let i = 0; i < input.items.length; i += 1) {
    const item = input.items[i];
    const lineNumber = i + 1;

    if (!isNonEmptyString(item.description)) {
      return fail(
        "INVALID_ITEM_DESCRIPTION",
        `El ítem #${lineNumber} debe tener una descripción válida.`
      );
    }

    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      return fail(
        "INVALID_ITEM_QUANTITY",
        `La cantidad del ítem #${lineNumber} debe ser mayor a 0.`
      );
    }

    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      return fail(
        "INVALID_ITEM_PRICE",
        `El precio unitario del ítem #${lineNumber} no puede ser negativo.`
      );
    }

    if (item.discountAmount !== undefined) {
      if (!Number.isFinite(item.discountAmount) || item.discountAmount < 0) {
        return fail(
          "INVALID_ITEM_DISCOUNT",
          `El descuento del ítem #${lineNumber} no puede ser negativo.`
        );
      }
      const lineGross = roundMoney(item.quantity * item.unitPrice);
      if (roundMoney(item.discountAmount) > lineGross) {
        return fail(
          "INVALID_ITEM_DISCOUNT",
          `El descuento del ítem #${lineNumber} no puede exceder su importe bruto (${lineGross.toFixed(2)}).`
        );
      }
    }

    if (
      item.taxRate !== undefined &&
      (!Number.isFinite(item.taxRate) || item.taxRate < 0 || item.taxRate > 100)
    ) {
      return fail(
        "INVALID_ITEM_TAX_RATE",
        `La tasa de impuesto del ítem #${lineNumber} debe estar entre 0 y 100.`
      );
    }
  }

  if (
    input.globalDiscount !== undefined &&
    (!Number.isFinite(input.globalDiscount) || input.globalDiscount < 0)
  ) {
    return fail(
      "INVALID_GLOBAL_DISCOUNT",
      "El descuento global no puede ser negativo."
    );
  }

  const totals = calculateOrderTotals(
    input.items,
    input.globalDiscount ?? 0,
    config
  );

  const initialPayments = input.initialPayments ?? [];
  let initialPaidTotal = 0;

  for (let i = 0; i < initialPayments.length; i += 1) {
    const payment = initialPayments[i];
    const paymentNumber = i + 1;

    if (!isNonEmptyString(payment.accountId)) {
      return fail(
        "MISSING_ACCOUNT_ID",
        `El pago inicial #${paymentNumber} debe indicar una cuenta de destino.`
      );
    }

    if (!Number.isFinite(payment.amount) || roundMoney(payment.amount) <= 0) {
      return fail(
        "INVALID_PAYMENT_AMOUNT",
        `El monto del pago inicial #${paymentNumber} debe ser mayor a 0.`
      );
    }

    initialPaidTotal = roundMoney(initialPaidTotal + roundMoney(payment.amount));
  }

  if (initialPaidTotal > totals.totalAmount) {
    return fail(
      "INITIAL_PAYMENT_EXCEEDS_TOTAL",
      `La suma de los pagos iniciales (${initialPaidTotal.toFixed(2)}) excede el total de la orden (${totals.totalAmount.toFixed(2)}).`
    );
  }

  if (
    !config.allowPartialPayments &&
    totals.totalAmount > 0 &&
    initialPaidTotal < totals.totalAmount
  ) {
    return fail(
      "PARTIAL_PAYMENT_NOT_ALLOWED",
      `La configuración actual no permite pagos parciales. Los pagos iniciales (${initialPaidTotal.toFixed(2)}) deben cubrir el total de la orden (${totals.totalAmount.toFixed(2)}).`
    );
  }

  if (config.requireOpenSession) {
    if (initialPayments.length > 0) {
      const missingSession = initialPayments.some(
        (payment) =>
          !isNonEmptyString(payment.sessionId) &&
          !isNonEmptyString(input.sessionId)
      );
      if (missingSession) {
        return fail(
          "OPEN_SESSION_REQUIRED",
          "Se requiere una sesión de caja abierta (sessionId) para registrar los pagos de esta orden."
        );
      }
    } else if (!isNonEmptyString(input.sessionId)) {
      return fail(
        "OPEN_SESSION_REQUIRED",
        "Se requiere una sesión de caja abierta (sessionId) para crear órdenes según la configuración activa."
      );
    }
  }

  return VALID_OK;
}

/**
 * Valida el registro de un pago (cobro, abono, egreso o reembolso).
 */
export function validateRegisterPaymentInput(
  input: RegisterPaymentInput,
  order?: Pick<TrxOrder, "paymentStatus" | "balanceDue" | "totalAmount"> | null,
  config: TrxConfig = DEFAULT_TRX_CONFIG
): ValidationResult {
  if (!isNonEmptyString(input.idempotencyKey)) {
    return fail(
      "EMPTY_IDEMPOTENCY_KEY",
      "La clave de idempotencia es obligatoria para registrar el pago."
    );
  }

  if (!isNonEmptyString(input.accountId)) {
    return fail(
      "MISSING_ACCOUNT_ID",
      "Debes seleccionar una cuenta válida para registrar el pago."
    );
  }

  if (!Number.isFinite(input.amount) || roundMoney(input.amount) <= 0) {
    return fail(
      "INVALID_PAYMENT_AMOUNT",
      "El monto del pago debe ser mayor a 0."
    );
  }

  if (config.requireOpenSession && !isNonEmptyString(input.sessionId)) {
    return fail(
      "OPEN_SESSION_REQUIRED",
      "Se requiere una sesión de caja abierta (sessionId) para registrar movimientos."
    );
  }

  if (order) {
    if (order.paymentStatus === "VOIDED") {
      return fail(
        "ORDER_VOIDED",
        "No se pueden registrar pagos sobre una orden anulada."
      );
    }

    if (input.direction === "IN") {
      const normalizedAmount = roundMoney(input.amount);
      const normalizedBalance = Math.max(0, roundMoney(order.balanceDue));

      if (normalizedAmount > normalizedBalance) {
        return fail(
          "OVERPAYMENT_NOT_ALLOWED",
          `El monto a cobrar (${normalizedAmount.toFixed(2)}) excede el saldo pendiente de la orden (${normalizedBalance.toFixed(2)}).`
        );
      }

      if (!config.allowPartialPayments && normalizedAmount < normalizedBalance) {
        return fail(
          "PARTIAL_PAYMENT_NOT_ALLOWED",
          `La configuración actual no permite pagos parciales. Debes cobrar el saldo pendiente completo (${normalizedBalance.toFixed(2)}).`
        );
      }
    }
  }

  return VALID_OK;
}

/**
 * Valida la anulación lógica (soft-void) de un pago.
 * Si la sesión de caja está cerrada y `config.allowVoidAfterClose` es `false`,
 * bloquea la anulación y sugiere registrar un reembolso (`REFUND`).
 */
export function validateVoidPaymentInput(
  payment: Pick<TrxPayment, "status">,
  reason: string,
  sessionStatus?: SessionStatus | null,
  config: Pick<TrxConfig, "allowVoidAfterClose"> = DEFAULT_TRX_CONFIG
): ValidationResult {
  if (payment.status === "VOIDED") {
    return fail(
      "PAYMENT_ALREADY_VOIDED",
      "El pago ya se encuentra anulado y no puede anularse nuevamente."
    );
  }

  if (!isNonEmptyString(reason) || reason.trim().length < 5) {
    return fail(
      "INVALID_VOID_REASON",
      "El motivo de anulación es obligatorio y debe tener al menos 5 caracteres."
    );
  }

  if (sessionStatus === "CLOSED" && !config.allowVoidAfterClose) {
    return fail(
      "VOID_AFTER_CLOSE_NOT_ALLOWED",
      "No se permite anular pagos de una sesión de caja ya cerrada. Registra un reembolso (REFUND) en su lugar."
    );
  }

  return VALID_OK;
}

/**
 * Valida una transferencia interna entre dos cuentas distintas.
 */
export function validateTransferInput(
  input: ValidateTransferInput
): ValidationResult {
  if (!isNonEmptyString(input.fromAccountId) || !isNonEmptyString(input.toAccountId)) {
    return fail(
      "MISSING_ACCOUNT_ID",
      "Debes indicar tanto la cuenta de origen como la cuenta de destino."
    );
  }

  if (input.fromAccountId.trim() === input.toAccountId.trim()) {
    return fail(
      "SAME_ACCOUNT_TRANSFER",
      "La cuenta de origen y la cuenta de destino deben ser distintas."
    );
  }

  if (!Number.isFinite(input.amount) || roundMoney(input.amount) <= 0) {
    return fail(
      "INVALID_TRANSFER_AMOUNT",
      "El monto a transferir debe ser mayor a 0."
    );
  }

  if (
    input.idempotencyKey !== undefined &&
    !isNonEmptyString(input.idempotencyKey)
  ) {
    return fail(
      "EMPTY_IDEMPOTENCY_KEY",
      "La clave de idempotencia no puede estar vacía."
    );
  }

  return VALID_OK;
}

/**
 * Valida los datos de cierre de una sesión de caja (`actualBalance` o `countedAmount` >= 0).
 */
export function validateCloseSessionInput(
  input: ValidateCloseSessionInput
): ValidationResult {
  if (input.sessionId !== undefined && !isNonEmptyString(input.sessionId)) {
    return fail(
      "MISSING_SESSION_ID",
      "El identificador de la sesión de caja es obligatorio."
    );
  }

  const resolvedBalance = input.actualBalance ?? input.countedAmount;

  if (resolvedBalance === undefined || !Number.isFinite(resolvedBalance)) {
    return fail(
      "INVALID_ACTUAL_BALANCE",
      "Debes ingresar un saldo real válido para realizar el cierre de caja."
    );
  }

  if (roundMoney(resolvedBalance) < 0) {
    return fail(
      "NEGATIVE_ACTUAL_BALANCE",
      "El saldo real de cierre de caja no puede ser negativo."
    );
  }

  return VALID_OK;
}
