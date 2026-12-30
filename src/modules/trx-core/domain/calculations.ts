// =============================================================================
// MOOPCODE MODULE :: trx-core v1.0.0
// Motor puro de cálculos financieros (determinista, sin Next.js/HTTP/Supabase).
// =============================================================================

import type {
  OrderPaymentStatus,
  PaymentMethod,
  TrxConfig,
  TrxPayment,
  TrxTransfer,
} from "./types";

export interface OrderItemCalculationInput {
  quantity: number;
  unitPrice: number;
  discount?: number;
  discountAmount?: number;
  taxRate?: number;
}

export interface OrderTotalsResult {
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  totalAmount: number;
}

export type ActiveOrderPaymentStatus = Exclude<OrderPaymentStatus, "VOIDED">;

export type OrderPaymentSummaryInput = Pick<
  TrxPayment,
  "direction" | "amount" | "status" | "referencePaymentId"
>;

export interface OrderPaymentSummaryResult {
  paidAmount: number;
  balanceDue: number;
  paymentStatus: ActiveOrderPaymentStatus;
}

export type CashSessionPaymentInput = Pick<
  TrxPayment,
  "direction" | "method" | "amount" | "status"
>;

export type CashSessionTransferInput =
  | readonly Pick<TrxTransfer, "amount">[]
  | number;

export interface CashSessionCalculationResult {
  openingBalance: number;
  totalIn: number;
  totalOut: number;
  netOperations: number;
  transfersIn: number;
  transfersOut: number;
  expectedBalance: number;
  byMethod: Readonly<Record<PaymentMethod, number>>;
  inByMethod: Readonly<Record<PaymentMethod, number>>;
  outByMethod: Readonly<Record<PaymentMethod, number>>;
}

export type CashArqueoStatus = "BALANCED" | "OVERAGE" | "SHORTAGE";

export interface CashArqueoResult {
  expectedBalance: number;
  actualBalance: number;
  difference: number;
  status: CashArqueoStatus;
}

/**
 * Redondea un valor monetario a 2 decimales de forma determinista para mitigar
 * imprecisiones de IEEE-754 (Number.EPSILON) y normalizar -0 a 0.
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const sign = value < 0 ? -1 : 1;
  const rounded =
    sign * (Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100);
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Calcula el subtotal neto de una línea de orden (cantidad * precio - descuento).
 * Nunca devuelve un monto negativo.
 */
export function calculateOrderItemSubtotal(
  item: OrderItemCalculationInput
): number {
  const quantity = Math.max(0, Number.isFinite(item.quantity) ? item.quantity : 0);
  const unitPrice = Math.max(
    0,
    Number.isFinite(item.unitPrice) ? item.unitPrice : 0
  );
  const rawDiscount = item.discount ?? item.discountAmount ?? 0;
  const discount = roundMoney(
    Math.max(0, Number.isFinite(rawDiscount) ? rawDiscount : 0)
  );
  const gross = roundMoney(quantity * unitPrice);
  return Math.max(0, roundMoney(gross - discount));
}

/**
 * Calcula totales autoritativos de una orden: subtotal bruto, descuento total,
 * impuestos (solo si `config.enableTax` está activo) y monto total final.
 */
export function calculateOrderTotals(
  items: readonly OrderItemCalculationInput[],
  globalDiscount = 0,
  config?: Pick<TrxConfig, "enableTax" | "defaultTaxRate">
): OrderTotalsResult {
  let subtotal = 0;
  let itemDiscountsTotal = 0;

  const lineEntries: Array<{ netBase: number; taxRate: number }> = [];
  const enableTax = Boolean(config?.enableTax);
  const defaultTaxRate = Math.max(
    0,
    Number.isFinite(config?.defaultTaxRate) ? (config?.defaultTaxRate ?? 0) : 0
  );

  for (const item of items) {
    const quantity = Math.max(
      0,
      Number.isFinite(item.quantity) ? item.quantity : 0
    );
    const unitPrice = Math.max(
      0,
      Number.isFinite(item.unitPrice) ? item.unitPrice : 0
    );
    const rawDiscount = item.discount ?? item.discountAmount ?? 0;
    const grossLine = roundMoney(quantity * unitPrice);
    const cappedItemDiscount = Math.min(
      grossLine,
      roundMoney(Math.max(0, Number.isFinite(rawDiscount) ? rawDiscount : 0))
    );
    const netBase = Math.max(0, roundMoney(grossLine - cappedItemDiscount));

    subtotal = roundMoney(subtotal + grossLine);
    itemDiscountsTotal = roundMoney(itemDiscountsTotal + cappedItemDiscount);

    const itemRate =
      item.taxRate !== undefined && Number.isFinite(item.taxRate)
        ? Math.max(0, item.taxRate)
        : defaultTaxRate;

    lineEntries.push({ netBase, taxRate: enableTax ? itemRate : 0 });
  }

  const netAfterItemDiscounts = Math.max(
    0,
    roundMoney(subtotal - itemDiscountsTotal)
  );
  const safeGlobalDiscount = Math.min(
    netAfterItemDiscounts,
    roundMoney(Math.max(0, Number.isFinite(globalDiscount) ? globalDiscount : 0))
  );

  const discountTotal = roundMoney(itemDiscountsTotal + safeGlobalDiscount);
  const taxableBase = Math.max(0, roundMoney(subtotal - discountTotal));

  let taxTotal = 0;

  if (enableTax && taxableBase > 0) {
    if (safeGlobalDiscount === 0) {
      for (const entry of lineEntries) {
        if (entry.netBase > 0 && entry.taxRate > 0) {
          taxTotal = roundMoney(
            taxTotal + roundMoney(entry.netBase * (entry.taxRate / 100))
          );
        }
      }
    } else {
      const hasCustomRates = lineEntries.some(
        (entry) => entry.taxRate !== defaultTaxRate
      );

      if (!hasCustomRates) {
        taxTotal = roundMoney(taxableBase * (defaultTaxRate / 100));
      } else if (netAfterItemDiscounts > 0) {
        const discountRatio = safeGlobalDiscount / netAfterItemDiscounts;
        for (const entry of lineEntries) {
          if (entry.netBase > 0 && entry.taxRate > 0) {
            const adjustedBase = Math.max(
              0,
              roundMoney(entry.netBase * (1 - discountRatio))
            );
            taxTotal = roundMoney(
              taxTotal + roundMoney(adjustedBase * (entry.taxRate / 100))
            );
          }
        }
      }
    }
  }

  const totalAmount = Math.max(
    0,
    roundMoney(subtotal - discountTotal + taxTotal)
  );

  return {
    subtotal,
    discountTotal,
    taxTotal,
    totalAmount,
  };
}

/**
 * Calcula el resumen de cobranza de una orden a partir de sus pagos asociados.
 * Ignora pagos VOIDED, suma los IN como abonados y resta los OUT que referencian
 * un pago previo (`referencePaymentId`, es decir, reembolsos).
 */
export function calculateOrderPaymentSummary(
  totalAmount: number,
  payments: readonly OrderPaymentSummaryInput[]
): OrderPaymentSummaryResult {
  const normalizedTotal = Math.max(0, roundMoney(totalAmount));
  let netPaid = 0;

  for (const payment of payments) {
    if (payment.status === "VOIDED") {
      continue;
    }

    const amount = Math.max(0, roundMoney(payment.amount));
    if (payment.direction === "IN") {
      netPaid = roundMoney(netPaid + amount);
    } else if (
      payment.direction === "OUT" &&
      payment.referencePaymentId !== null &&
      payment.referencePaymentId.trim().length > 0
    ) {
      netPaid = roundMoney(netPaid - amount);
    }
  }

  const paidAmount = Math.max(0, roundMoney(netPaid));
  const balanceDue = Math.max(0, roundMoney(normalizedTotal - paidAmount));

  let paymentStatus: ActiveOrderPaymentStatus;
  if (normalizedTotal > 0 && balanceDue === 0) {
    paymentStatus = "PAID";
  } else if (paidAmount > 0) {
    paymentStatus = "PARTIAL";
  } else {
    paymentStatus = "PENDING";
  }

  return {
    paidAmount,
    balanceDue,
    paymentStatus,
  };
}

function sumTransfers(transfers: CashSessionTransferInput): number {
  if (typeof transfers === "number") {
    return Math.max(0, roundMoney(transfers));
  }
  let total = 0;
  for (const transfer of transfers) {
    total = roundMoney(total + Math.max(0, roundMoney(transfer.amount)));
  }
  return total;
}

/**
 * Calcula el resumen operativo y saldo esperado de una sesión de caja.
 * Las transferencias internas afectan el saldo esperado (`expectedBalance`),
 * pero NO se contabilizan como ingresos/ventas ni egresos/gastos operativos.
 */
export function calculateCashSessionSummary(
  openingBalance: number,
  payments: readonly CashSessionPaymentInput[],
  transfersIn: CashSessionTransferInput = [],
  transfersOut: CashSessionTransferInput = []
): CashSessionCalculationResult {
  const normalizedOpening = roundMoney(openingBalance);

  const inByMethod: Record<PaymentMethod, number> = {
    CASH: 0,
    QR: 0,
    TRANSFER: 0,
    CARD: 0,
  };

  const outByMethod: Record<PaymentMethod, number> = {
    CASH: 0,
    QR: 0,
    TRANSFER: 0,
    CARD: 0,
  };

  let totalIn = 0;
  let totalOut = 0;

  for (const payment of payments) {
    if (payment.status === "VOIDED") {
      continue;
    }

    const amount = Math.max(0, roundMoney(payment.amount));
    if (payment.direction === "IN") {
      totalIn = roundMoney(totalIn + amount);
      inByMethod[payment.method] = roundMoney(
        inByMethod[payment.method] + amount
      );
    } else {
      totalOut = roundMoney(totalOut + amount);
      outByMethod[payment.method] = roundMoney(
        outByMethod[payment.method] + amount
      );
    }
  }

  const byMethod: Record<PaymentMethod, number> = {
    CASH: roundMoney(inByMethod.CASH - outByMethod.CASH),
    QR: roundMoney(inByMethod.QR - outByMethod.QR),
    TRANSFER: roundMoney(inByMethod.TRANSFER - outByMethod.TRANSFER),
    CARD: roundMoney(inByMethod.CARD - outByMethod.CARD),
  };

  const totalTransfersIn = sumTransfers(transfersIn);
  const totalTransfersOut = sumTransfers(transfersOut);
  const netOperations = roundMoney(totalIn - totalOut);
  const expectedBalance = roundMoney(
    normalizedOpening + totalIn - totalOut + totalTransfersIn - totalTransfersOut
  );

  return {
    openingBalance: normalizedOpening,
    totalIn,
    totalOut,
    netOperations,
    transfersIn: totalTransfersIn,
    transfersOut: totalTransfersOut,
    expectedBalance,
    byMethod,
    inByMethod,
    outByMethod,
  };
}

/**
 * Compara el saldo esperado con el saldo físico contado al cierre de caja.
 */
export function calculateCashArqueo(
  expectedBalance: number,
  actualBalance: number
): CashArqueoResult {
  const expected = roundMoney(expectedBalance);
  const actual = roundMoney(actualBalance);
  const difference = roundMoney(actual - expected);

  let status: CashArqueoStatus;
  if (difference === 0) {
    status = "BALANCED";
  } else if (difference > 0) {
    status = "OVERAGE";
  } else {
    status = "SHORTAGE";
  }

  return {
    expectedBalance: expected,
    actualBalance: actual,
    difference,
    status,
  };
}
