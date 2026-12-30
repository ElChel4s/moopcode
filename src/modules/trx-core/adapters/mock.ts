// =============================================================================
// MOOPCODE MODULE :: trx-core v1.0.0
// Adaptador en memoria (Mock) para /lab y pruebas locales sin base de datos.
// =============================================================================

import { DEFAULT_TRX_CONFIG } from "../config";
import {
  calculateCashArqueo,
  calculateCashSessionSummary,
  calculateOrderPaymentSummary,
  calculateOrderTotals,
  roundMoney,
} from "../domain/calculations";
import type {
  CategoryKind,
  CreateAccountInput,
  CreateCategoryInput,
  CreateOrderResult,
  JsonObject,
  LedgerSummaryReport,
  OpenCashSessionInput,
  OrderListFilters,
  PaginatedResult,
  PaymentListFilters,
  RegisterPaymentInput,
  RegisterPaymentResult,
  TransferBetweenAccountsInput,
  TransferBetweenAccountsResult,
  TrxAccount,
  TrxAuditAction,
  TrxAuditEntityType,
  TrxAuditLog,
  TrxCashSession,
  TrxCategory,
  TrxConfig,
  TrxConfigRecord,
  TrxOrder,
  TrxOrderItem,
  TrxPayment,
  TrxTransfer,
  VoidPaymentResult,
} from "../domain/types";
import type {
  AuditLogListFilters,
  CloseSessionRepositoryInput,
  CreateOrderRepositoryInput,
  DailyReportResult,
  OrderDetail,
  RefundPaymentInput,
  SessionListFilters,
  SessionRuntimeData,
  TrxRepository,
  UpdateAccountPatch,
  UpdateCategoryPatch,
  UpdateOrderPatch,
} from "./repository";

export const MOCK_TRX_ORG_ID = "00000000-0000-4000-8000-000000000001";
export const MOCK_TRX_ACTOR_ID = "00000000-0000-4000-8000-000000000099";

interface MockStore {
  configs: Map<string, TrxConfigRecord>;
  accounts: TrxAccount[];
  categories: TrxCategory[];
  sessions: TrxCashSession[];
  orders: TrxOrder[];
  orderItems: TrxOrderItem[];
  payments: TrxPayment[];
  transfers: TrxTransfer[];
  auditLogs: TrxAuditLog[];
  sequenceByOrgYear: Map<string, number>;
  idCounter: number;
}

function isoOffsetHours(hoursAgo: number): string {
  return new Date(Date.now() - hoursAgo * 3_600_000).toISOString();
}

function todayDateIso(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return date.toISOString().slice(0, 10);
}

function toJsonSnapshot<T extends object>(record: T): JsonObject {
  return JSON.parse(JSON.stringify(record)) as JsonObject;
}

function cloneRecord<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function nextMockUuid(store: MockStore, namespaceHex: string): string {
  store.idCounter += 1;
  const suffix = store.idCounter.toString(16).padStart(12, "0");
  return `00000000-${namespaceHex}-4000-8000-${suffix}`;
}

function appendAudit(
  store: MockStore,
  params: {
    orgId: string;
    entityType: TrxAuditEntityType;
    entityId: string;
    action: TrxAuditAction;
    actorId: string | null;
    reason?: string | null;
    beforeData?: JsonObject | null;
    afterData?: JsonObject | null;
    createdAt?: string;
  }
): TrxAuditLog {
  const entry: TrxAuditLog = {
    id: nextMockUuid(store, "a0d1"),
    orgId: params.orgId,
    entityType: params.entityType,
    entityId: params.entityId,
    action: params.action,
    actorId: params.actorId,
    reason: params.reason ?? null,
    beforeData: params.beforeData ?? null,
    afterData: params.afterData ?? null,
    createdAt: params.createdAt ?? new Date().toISOString(),
  };
  store.auditLogs.unshift(entry);
  return entry;
}

function createInitialStore(seedOrgId: string): MockStore {
  const createdBase = isoOffsetHours(8);
  const year = new Date().getUTCFullYear();

  const accCashMainId = "00000000-acc1-4000-8000-000000000001";
  const accQrBankId = "00000000-acc1-4000-8000-000000000002";
  const accPettyCashId = "00000000-acc1-4000-8000-000000000003";

  const catSalesId = "00000000-ca71-4000-8000-000000000001";
  const catServicesId = "00000000-ca71-4000-8000-000000000002";
  const catSuppliersId = "00000000-ca71-4000-8000-000000000003";
  const catOpsExpenseId = "00000000-ca71-4000-8000-000000000004";

  const openSessionId = "00000000-5e51-4000-8000-000000000001";

  const order1Id = "00000000-0rd1-4000-8000-000000000001";
  const order2Id = "00000000-0rd1-4000-8000-000000000002";
  const order3Id = "00000000-0rd1-4000-8000-000000000003";

  const pay1CashId = "00000000-ba71-4000-8000-000000000001";
  const pay1QrId = "00000000-ba71-4000-8000-000000000002";
  const pay2CashId = "00000000-ba71-4000-8000-000000000003";
  const payExpenseId = "00000000-ba71-4000-8000-000000000004";

  const transfer1Id = "00000000-7fa1-4000-8000-000000000001";

  const configRecord: TrxConfigRecord = {
    orgId: seedOrgId,
    ...DEFAULT_TRX_CONFIG,
    createdAt: createdBase,
    updatedAt: createdBase,
  };

  // Saldos coherentes con movimientos sembrados:
  // Caja Principal: 500 opening + 380 (order1) + 400 (order2) - 85 (gasto) - 150 (transfer out) = 1045.00
  // QR Banco: 1200 opening + 300 (order1) = 1500.00
  // Caja Chica: 250 opening + 150 (transfer in) = 400.00
  const accounts: TrxAccount[] = [
    {
      id: accCashMainId,
      orgId: seedOrgId,
      name: "Caja Principal",
      type: "CASH",
      currency: "BOB",
      openingBalance: 500,
      currentBalance: 1045,
      isActive: true,
      metadata: { location: "Mostrador 1" },
      createdAt: createdBase,
      updatedAt: isoOffsetHours(1),
    },
    {
      id: accQrBankId,
      orgId: seedOrgId,
      name: "QR Banco",
      type: "QR",
      currency: "BOB",
      openingBalance: 1200,
      currentBalance: 1500,
      isActive: true,
      metadata: { bank: "Banco Nacional" },
      createdAt: createdBase,
      updatedAt: isoOffsetHours(3),
    },
    {
      id: accPettyCashId,
      orgId: seedOrgId,
      name: "Caja Chica",
      type: "CASH",
      currency: "BOB",
      openingBalance: 250,
      currentBalance: 400,
      isActive: true,
      metadata: { location: "Administración" },
      createdAt: createdBase,
      updatedAt: isoOffsetHours(1),
    },
  ];

  const categories: TrxCategory[] = [
    {
      id: catSalesId,
      orgId: seedOrgId,
      kind: "INCOME",
      name: "Venta de productos",
      description: "Ingresos por venta directa de mercadería y pedidos.",
      isActive: true,
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: catServicesId,
      orgId: seedOrgId,
      kind: "INCOME",
      name: "Servicios",
      description: "Ingresos por servicios técnicos, instalaciones y mantenimiento.",
      isActive: true,
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: catSuppliersId,
      orgId: seedOrgId,
      kind: "EXPENSE",
      name: "Proveedores",
      description: "Pagos a proveedores y reposición de insumos.",
      isActive: true,
      createdAt: createdBase,
      updatedAt: createdBase,
    },
    {
      id: catOpsExpenseId,
      orgId: seedOrgId,
      kind: "EXPENSE",
      name: "Gastos operativos",
      description: "Gastos menores de operación, envíos y suministros.",
      isActive: true,
      createdAt: createdBase,
      updatedAt: createdBase,
    },
  ];

  const sessions: TrxCashSession[] = [
    {
      id: openSessionId,
      orgId: seedOrgId,
      accountId: accCashMainId,
      openedBy: MOCK_TRX_ACTOR_ID,
      closedBy: null,
      status: "OPEN",
      openingAmount: 500,
      expectedAmount: null,
      countedAmount: null,
      differenceAmount: null,
      notes: "Turno mañana — Caja Principal",
      openedAt: isoOffsetHours(6),
      closedAt: null,
      createdAt: isoOffsetHours(6),
      updatedAt: isoOffsetHours(6),
    },
  ];

  const orders: TrxOrder[] = [
    {
      id: order1Id,
      orgId: seedOrgId,
      code: `TRX-${year}-0001`,
      customerName: "Distribuidora Andina",
      customerRefId: null,
      sellerId: MOCK_TRX_ACTOR_ID,
      categoryId: catSalesId,
      currency: "BOB",
      subtotal: 700,
      discountTotal: 20,
      taxTotal: 0,
      totalAmount: 680,
      paidAmount: 680,
      balanceDue: 0,
      paymentStatus: "PAID",
      dueDate: todayDateIso(0),
      notes: "Pago mixto en efectivo y QR al momento de la entrega.",
      metadata: { channel: "Mostrador" },
      idempotencyKey: "seed-order-0001",
      voidReason: null,
      voidedAt: null,
      voidedBy: null,
      createdBy: MOCK_TRX_ACTOR_ID,
      createdAt: isoOffsetHours(4),
      updatedAt: isoOffsetHours(4),
    },
    {
      id: order2Id,
      orgId: seedOrgId,
      code: `TRX-${year}-0002`,
      customerName: "Boutique Altiplano",
      customerRefId: null,
      sellerId: MOCK_TRX_ACTOR_ID,
      categoryId: catServicesId,
      currency: "BOB",
      subtotal: 950,
      discountTotal: 0,
      taxTotal: 0,
      totalAmount: 950,
      paidAmount: 400,
      balanceDue: 550,
      paymentStatus: "PARTIAL",
      dueDate: todayDateIso(5),
      notes: "Anticipo del 42% recibido; saldo contra entrega.",
      metadata: { channel: "WhatsApp" },
      idempotencyKey: "seed-order-0002",
      voidReason: null,
      voidedAt: null,
      voidedBy: null,
      createdBy: MOCK_TRX_ACTOR_ID,
      createdAt: isoOffsetHours(3),
      updatedAt: isoOffsetHours(3),
    },
    {
      id: order3Id,
      orgId: seedOrgId,
      code: `TRX-${year}-0003`,
      customerName: "Café del Valle",
      customerRefId: null,
      sellerId: MOCK_TRX_ACTOR_ID,
      categoryId: catSalesId,
      currency: "BOB",
      subtotal: 420,
      discountTotal: 0,
      taxTotal: 0,
      totalAmount: 420,
      paidAmount: 0,
      balanceDue: 420,
      paymentStatus: "PENDING",
      dueDate: todayDateIso(7),
      notes: "Pedido a crédito 7 días.",
      metadata: { channel: "Corporativo" },
      idempotencyKey: "seed-order-0003",
      voidReason: null,
      voidedAt: null,
      voidedBy: null,
      createdBy: MOCK_TRX_ACTOR_ID,
      createdAt: isoOffsetHours(2),
      updatedAt: isoOffsetHours(2),
    },
  ];

  const orderItems: TrxOrderItem[] = [
    {
      id: "00000000-17e1-4000-8000-000000000001",
      orgId: seedOrgId,
      orderId: order1Id,
      itemRefId: null,
      description: "Lote de empaques térmicos (x100)",
      quantity: 2,
      unitPrice: 250,
      discountAmount: 20,
      taxRate: 0,
      taxAmount: 0,
      lineTotal: 480,
      metadata: {},
      createdAt: isoOffsetHours(4),
    },
    {
      id: "00000000-17e1-4000-8000-000000000002",
      orgId: seedOrgId,
      orderId: order1Id,
      itemRefId: null,
      description: "Etiquetado personalizado",
      quantity: 1,
      unitPrice: 200,
      discountAmount: 0,
      taxRate: 0,
      taxAmount: 0,
      lineTotal: 200,
      metadata: {},
      createdAt: isoOffsetHours(4),
    },
    {
      id: "00000000-17e1-4000-8000-000000000003",
      orgId: seedOrgId,
      orderId: order2Id,
      itemRefId: null,
      description: "Instalación de punto de venta",
      quantity: 1,
      unitPrice: 650,
      discountAmount: 0,
      taxRate: 0,
      taxAmount: 0,
      lineTotal: 650,
      metadata: {},
      createdAt: isoOffsetHours(3),
    },
    {
      id: "00000000-17e1-4000-8000-000000000004",
      orgId: seedOrgId,
      orderId: order2Id,
      itemRefId: null,
      description: "Capacitación de personal (3h)",
      quantity: 1,
      unitPrice: 300,
      discountAmount: 0,
      taxRate: 0,
      taxAmount: 0,
      lineTotal: 300,
      metadata: {},
      createdAt: isoOffsetHours(3),
    },
    {
      id: "00000000-17e1-4000-8000-000000000005",
      orgId: seedOrgId,
      orderId: order3Id,
      itemRefId: null,
      description: "Insumos de cafetería mayorista",
      quantity: 3,
      unitPrice: 140,
      discountAmount: 0,
      taxRate: 0,
      taxAmount: 0,
      lineTotal: 420,
      metadata: {},
      createdAt: isoOffsetHours(2),
    },
  ];

  const payments: TrxPayment[] = [
    {
      id: pay1CashId,
      orgId: seedOrgId,
      orderId: order1Id,
      accountId: accCashMainId,
      sessionId: openSessionId,
      categoryId: catSalesId,
      referencePaymentId: null,
      direction: "IN",
      method: "CASH",
      amount: 380,
      currency: "BOB",
      status: "POSTED",
      referenceCode: "REC-001",
      notes: "Pago parcial efectivo — orden 0001",
      voidReason: null,
      voidedAt: null,
      voidedBy: null,
      idempotencyKey: "seed-pay-0001-cash",
      createdBy: MOCK_TRX_ACTOR_ID,
      createdAt: isoOffsetHours(4),
      updatedAt: isoOffsetHours(4),
    },
    {
      id: pay1QrId,
      orgId: seedOrgId,
      orderId: order1Id,
      accountId: accQrBankId,
      sessionId: null,
      categoryId: catSalesId,
      referencePaymentId: null,
      direction: "IN",
      method: "QR",
      amount: 300,
      currency: "BOB",
      status: "POSTED",
      referenceCode: "QR-88412",
      notes: "Complemento QR — orden 0001",
      voidReason: null,
      voidedAt: null,
      voidedBy: null,
      idempotencyKey: "seed-pay-0001-qr",
      createdBy: MOCK_TRX_ACTOR_ID,
      createdAt: isoOffsetHours(4),
      updatedAt: isoOffsetHours(4),
    },
    {
      id: pay2CashId,
      orgId: seedOrgId,
      orderId: order2Id,
      accountId: accCashMainId,
      sessionId: openSessionId,
      categoryId: catServicesId,
      referencePaymentId: null,
      direction: "IN",
      method: "CASH",
      amount: 400,
      currency: "BOB",
      status: "POSTED",
      referenceCode: "REC-002",
      notes: "Anticipo inicial en efectivo — orden 0002",
      voidReason: null,
      voidedAt: null,
      voidedBy: null,
      idempotencyKey: "seed-pay-0002-cash",
      createdBy: MOCK_TRX_ACTOR_ID,
      createdAt: isoOffsetHours(3),
      updatedAt: isoOffsetHours(3),
    },
    {
      id: payExpenseId,
      orgId: seedOrgId,
      orderId: null,
      accountId: accCashMainId,
      sessionId: openSessionId,
      categoryId: catOpsExpenseId,
      referencePaymentId: null,
      direction: "OUT",
      method: "CASH",
      amount: 85,
      currency: "BOB",
      status: "POSTED",
      referenceCode: "EGR-014",
      notes: "Delivery local y papelería de mostrador",
      voidReason: null,
      voidedAt: null,
      voidedBy: null,
      idempotencyKey: "seed-pay-expense-001",
      createdBy: MOCK_TRX_ACTOR_ID,
      createdAt: isoOffsetHours(2),
      updatedAt: isoOffsetHours(2),
    },
  ];

  const transfers: TrxTransfer[] = [
    {
      id: transfer1Id,
      orgId: seedOrgId,
      fromAccountId: accCashMainId,
      toAccountId: accPettyCashId,
      fromSessionId: openSessionId,
      toSessionId: null,
      amount: 150,
      currency: "BOB",
      referenceCode: "TRF-001",
      notes: "Reposición de Caja Chica desde Caja Principal",
      idempotencyKey: "seed-transfer-0001",
      createdBy: MOCK_TRX_ACTOR_ID,
      createdAt: isoOffsetHours(1),
    },
  ];

  const store: MockStore = {
    configs: new Map([[seedOrgId, configRecord]]),
    accounts,
    categories,
    sessions,
    orders,
    orderItems,
    payments,
    transfers,
    auditLogs: [],
    sequenceByOrgYear: new Map([[`${seedOrgId}:${year}:TRX`, 3]]),
    idCounter: 100,
  };

  appendAudit(store, {
    orgId: seedOrgId,
    entityType: "trx_cash_sessions",
    entityId: openSessionId,
    action: "SESSION_OPENED",
    actorId: MOCK_TRX_ACTOR_ID,
    afterData: toJsonSnapshot(sessions[0]),
    createdAt: isoOffsetHours(6),
  });
  appendAudit(store, {
    orgId: seedOrgId,
    entityType: "trx_orders",
    entityId: order1Id,
    action: "ORDER_CREATED",
    actorId: MOCK_TRX_ACTOR_ID,
    afterData: toJsonSnapshot(orders[0]),
    createdAt: isoOffsetHours(4),
  });
  appendAudit(store, {
    orgId: seedOrgId,
    entityType: "trx_transfers",
    entityId: transfer1Id,
    action: "TRANSFER_CREATED",
    actorId: MOCK_TRX_ACTOR_ID,
    afterData: toJsonSnapshot(transfers[0]),
    createdAt: isoOffsetHours(1),
  });

  return store;
}

export function createMockTrxRepository(
  seedOrgId: string = MOCK_TRX_ORG_ID
): TrxRepository {
  const store = createInitialStore(seedOrgId);

  function ensureConfig(orgId: string): TrxConfigRecord {
    const existing = store.configs.get(orgId);
    if (existing) {
      return existing;
    }
    const now = new Date().toISOString();
    const created: TrxConfigRecord = {
      orgId,
      ...DEFAULT_TRX_CONFIG,
      createdAt: now,
      updatedAt: now,
    };
    store.configs.set(orgId, created);
    return created;
  }

  function nextOrderCode(orgId: string, prefix: string): string {
    const year = new Date().getUTCFullYear();
    const cleanPrefix = prefix.trim().toUpperCase() || "TRX";
    const key = `${orgId}:${year}:${cleanPrefix}`;
    const nextVal = (store.sequenceByOrgYear.get(key) ?? 0) + 1;
    store.sequenceByOrgYear.set(key, nextVal);
    return `${cleanPrefix}-${year}-${String(nextVal).padStart(4, "0")}`;
  }

  function recalculateOrderInStore(order: TrxOrder): TrxOrder {
    if (order.paymentStatus === "VOIDED") {
      return order;
    }
    const relatedPayments = store.payments.filter(
      (p) => p.orgId === order.orgId && p.orderId === order.id
    );
    const summary = calculateOrderPaymentSummary(
      order.totalAmount,
      relatedPayments
    );
    order.paidAmount = summary.paidAmount;
    order.balanceDue = summary.balanceDue;
    order.paymentStatus = summary.paymentStatus;
    order.updatedAt = new Date().toISOString();
    return order;
  }

  function findAccountOrThrow(orgId: string, accountId: string): TrxAccount {
    const account = store.accounts.find(
      (acc) => acc.orgId === orgId && acc.id === accountId
    );
    if (!account) {
      throw new Error(`Cuenta no encontrada: ${accountId}`);
    }
    return account;
  }

  function registerPaymentInternal(
    orgId: string,
    input: Omit<RegisterPaymentInput, "orgId">
  ): RegisterPaymentResult {
    const idem = input.idempotencyKey.trim();
    if (idem.length > 0) {
      const existing = store.payments.find(
        (p) => p.orgId === orgId && p.idempotencyKey === idem
      );
      if (existing) {
        const linkedOrder = existing.orderId
          ? (store.orders.find(
              (o) => o.orgId === orgId && o.id === existing.orderId
            ) ?? null)
          : null;
        return {
          payment: cloneRecord(existing),
          order: linkedOrder ? cloneRecord(linkedOrder) : null,
          replayedFromIdempotency: true,
        };
      }
    }

    const config = ensureConfig(orgId);
    const account = findAccountOrThrow(orgId, input.accountId);
    if (!account.isActive) {
      throw new Error("No se pueden registrar movimientos en una cuenta inactiva.");
    }

    let resolvedSessionId = input.sessionId ?? null;
    if (resolvedSessionId) {
      const session = store.sessions.find(
        (s) =>
          s.orgId === orgId &&
          s.id === resolvedSessionId &&
          s.accountId === account.id
      );
      if (!session || session.status !== "OPEN") {
        throw new Error(
          "La sesión de caja indicada no existe o no está abierta para esta cuenta."
        );
      }
    } else if (config.requireOpenSession) {
      const openSession = store.sessions.find(
        (s) =>
          s.orgId === orgId &&
          s.accountId === account.id &&
          s.status === "OPEN"
      );
      if (!openSession) {
        throw new Error(
          "Se requiere una sesión de caja abierta para registrar movimientos."
        );
      }
      resolvedSessionId = openSession.id;
    }

    let targetOrder: TrxOrder | null = null;
    if (input.orderId) {
      targetOrder =
        store.orders.find(
          (o) => o.orgId === orgId && o.id === input.orderId
        ) ?? null;
      if (!targetOrder) {
        throw new Error(`Orden no encontrada: ${input.orderId}`);
      }
      if (targetOrder.paymentStatus === "VOIDED") {
        throw new Error("No se pueden registrar pagos sobre una orden anulada.");
      }
      if (
        input.direction === "IN" &&
        roundMoney(input.amount) > targetOrder.balanceDue
      ) {
        throw new Error("El monto a cobrar excede el saldo pendiente de la orden.");
      }
    }

    const now = new Date().toISOString();
    const amount = roundMoney(input.amount);
    const payment: TrxPayment = {
      id: nextMockUuid(store, "ba71"),
      orgId,
      orderId: input.orderId ?? null,
      accountId: account.id,
      sessionId: resolvedSessionId,
      categoryId: input.categoryId ?? null,
      referencePaymentId: input.referencePaymentId ?? null,
      direction: input.direction,
      method: input.method,
      amount,
      currency: input.currency ?? config.defaultCurrency,
      status: "POSTED",
      referenceCode: input.referenceCode?.trim() || null,
      notes: input.notes?.trim() || null,
      voidReason: null,
      voidedAt: null,
      voidedBy: null,
      idempotencyKey: idem || null,
      createdBy: input.actorId,
      createdAt: now,
      updatedAt: now,
    };

    store.payments.unshift(payment);

    account.currentBalance =
      input.direction === "IN"
        ? roundMoney(account.currentBalance + amount)
        : roundMoney(account.currentBalance - amount);
    account.updatedAt = now;

    if (targetOrder) {
      recalculateOrderInStore(targetOrder);
    }

    appendAudit(store, {
      orgId,
      entityType: "trx_payments",
      entityId: payment.id,
      action: "PAYMENT_CREATED",
      actorId: input.actorId,
      afterData: toJsonSnapshot(payment),
      createdAt: now,
    });

    return {
      payment: cloneRecord(payment),
      order: targetOrder ? cloneRecord(targetOrder) : null,
      replayedFromIdempotency: false,
    };
  }

  const repository: TrxRepository = {
    async getConfig(orgId) {
      return cloneRecord(ensureConfig(orgId));
    },

    async upsertConfig(orgId, patch) {
      const current = ensureConfig(orgId);
      const before = toJsonSnapshot(current);
      const now = new Date().toISOString();
      const updated: TrxConfigRecord = {
        ...current,
        allowPartialPayments:
          patch.allowPartialPayments ?? current.allowPartialPayments,
        requireOpenSession:
          patch.requireOpenSession ?? current.requireOpenSession,
        allowVoidAfterClose:
          patch.allowVoidAfterClose ?? current.allowVoidAfterClose,
        enableSellerTracking:
          patch.enableSellerTracking ?? current.enableSellerTracking,
        enableTax: patch.enableTax ?? current.enableTax,
        defaultTaxRate:
          patch.defaultTaxRate !== undefined
            ? roundMoney(patch.defaultTaxRate)
            : current.defaultTaxRate,
        defaultCurrency: patch.defaultCurrency ?? current.defaultCurrency,
        orderCodePrefix:
          patch.orderCodePrefix !== undefined
            ? patch.orderCodePrefix.trim().toUpperCase()
            : current.orderCodePrefix,
        updatedAt: now,
      };
      store.configs.set(orgId, updated);
      appendAudit(store, {
        orgId,
        entityType: "trx_config",
        entityId: orgId,
        action: "CONFIG_UPDATED",
        actorId: patch.actorId ?? null,
        beforeData: before,
        afterData: toJsonSnapshot(updated),
        createdAt: now,
      });
      return cloneRecord(updated);
    },

    async listAccounts(orgId) {
      return store.accounts
        .filter((a) => a.orgId === orgId)
        .map((a) => cloneRecord(a));
    },

    async createAccount(
      orgId,
      input: Omit<CreateAccountInput, "orgId"> & { actorId?: string }
    ) {
      const config = ensureConfig(orgId);
      const now = new Date().toISOString();
      const openingBalance = roundMoney(input.openingBalance ?? 0);
      const account: TrxAccount = {
        id: nextMockUuid(store, "acc1"),
        orgId,
        name: input.name.trim(),
        type: input.type,
        currency: input.currency ?? config.defaultCurrency,
        openingBalance,
        currentBalance: openingBalance,
        isActive: true,
        metadata: input.metadata ?? {},
        createdAt: now,
        updatedAt: now,
      };
      store.accounts.push(account);
      appendAudit(store, {
        orgId,
        entityType: "trx_accounts",
        entityId: account.id,
        action: "ACCOUNT_CREATED",
        actorId: input.actorId ?? null,
        afterData: toJsonSnapshot(account),
        createdAt: now,
      });
      return cloneRecord(account);
    },

    async updateAccount(orgId, id, patch: UpdateAccountPatch) {
      const account = findAccountOrThrow(orgId, id);
      const before = toJsonSnapshot(account);
      const now = new Date().toISOString();
      if (patch.name !== undefined) account.name = patch.name.trim();
      if (patch.type !== undefined) account.type = patch.type;
      if (patch.currency !== undefined) account.currency = patch.currency;
      if (patch.isActive !== undefined) account.isActive = patch.isActive;
      if (patch.metadata !== undefined) account.metadata = patch.metadata;
      account.updatedAt = now;

      appendAudit(store, {
        orgId,
        entityType: "trx_accounts",
        entityId: account.id,
        action: "ACCOUNT_UPDATED",
        actorId: patch.actorId ?? null,
        beforeData: before,
        afterData: toJsonSnapshot(account),
        createdAt: now,
      });
      return cloneRecord(account);
    },

    async listCategories(orgId, kind?: CategoryKind) {
      return store.categories
        .filter((c) => c.orgId === orgId && (kind ? c.kind === kind : true))
        .map((c) => cloneRecord(c));
    },

    async createCategory(
      orgId,
      input: Omit<CreateCategoryInput, "orgId"> & { actorId?: string }
    ) {
      const normalizedName = input.name.trim().toLowerCase();
      const duplicate = store.categories.some(
        (c) =>
          c.orgId === orgId &&
          c.kind === input.kind &&
          c.name.trim().toLowerCase() === normalizedName
      );
      if (duplicate) {
        throw new Error("Ya existe una categoría con ese nombre y tipo.");
      }

      const now = new Date().toISOString();
      const category: TrxCategory = {
        id: nextMockUuid(store, "ca71"),
        orgId,
        kind: input.kind,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      };
      store.categories.push(category);
      appendAudit(store, {
        orgId,
        entityType: "trx_categories",
        entityId: category.id,
        action: "CATEGORY_CREATED",
        actorId: input.actorId ?? null,
        afterData: toJsonSnapshot(category),
        createdAt: now,
      });
      return cloneRecord(category);
    },

    async updateCategory(orgId, id, patch: UpdateCategoryPatch) {
      const category = store.categories.find(
        (c) => c.orgId === orgId && c.id === id
      );
      if (!category) {
        throw new Error(`Categoría no encontrada: ${id}`);
      }
      const before = toJsonSnapshot(category);
      const now = new Date().toISOString();
      if (patch.name !== undefined) category.name = patch.name.trim();
      if (patch.description !== undefined) {
        category.description = patch.description?.trim() || null;
      }
      if (patch.isActive !== undefined) category.isActive = patch.isActive;
      category.updatedAt = now;

      appendAudit(store, {
        orgId,
        entityType: "trx_categories",
        entityId: category.id,
        action: "CATEGORY_UPDATED",
        actorId: patch.actorId ?? null,
        beforeData: before,
        afterData: toJsonSnapshot(category),
        createdAt: now,
      });
      return cloneRecord(category);
    },

    async openSession(orgId, input: Omit<OpenCashSessionInput, "orgId">) {
      const account = findAccountOrThrow(orgId, input.accountId);
      if (!account.isActive) {
        throw new Error("No se puede abrir turno en una cuenta inactiva.");
      }

      const existingOpen = store.sessions.find(
        (s) =>
          s.orgId === orgId &&
          s.accountId === input.accountId &&
          s.status === "OPEN"
      );
      if (existingOpen) {
        throw new Error(
          "Esta cuenta ya tiene una sesión de caja abierta. Ciérrala antes de abrir una nueva."
        );
      }

      const now = new Date().toISOString();
      const session: TrxCashSession = {
        id: nextMockUuid(store, "5e51"),
        orgId,
        accountId: input.accountId,
        openedBy: input.actorId,
        closedBy: null,
        status: "OPEN",
        openingAmount: roundMoney(input.openingAmount),
        expectedAmount: null,
        countedAmount: null,
        differenceAmount: null,
        notes: input.notes?.trim() || null,
        openedAt: now,
        closedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      store.sessions.unshift(session);

      appendAudit(store, {
        orgId,
        entityType: "trx_cash_sessions",
        entityId: session.id,
        action: "SESSION_OPENED",
        actorId: input.actorId,
        afterData: toJsonSnapshot(session),
        createdAt: now,
      });

      return cloneRecord(session);
    },

    async getCurrentSession(orgId, accountId) {
      const open = store.sessions.find(
        (s) =>
          s.orgId === orgId && s.accountId === accountId && s.status === "OPEN"
      );
      return open ? cloneRecord(open) : null;
    },

    async getSessionById(orgId, sessionId) {
      const session = store.sessions.find(
        (s) => s.orgId === orgId && s.id === sessionId
      );
      return session ? cloneRecord(session) : null;
    },

    async getSessionMovements(orgId, sessionId): Promise<SessionRuntimeData | null> {
      const session = store.sessions.find(
        (s) => s.orgId === orgId && s.id === sessionId
      );
      if (!session) return null;

      const payments = store.payments.filter(
        (p) => p.orgId === orgId && p.sessionId === sessionId
      );
      const transfersIn = store.transfers.filter(
        (t) => t.orgId === orgId && t.toSessionId === sessionId
      );
      const transfersOut = store.transfers.filter(
        (t) => t.orgId === orgId && t.fromSessionId === sessionId
      );

      return {
        session: cloneRecord(session),
        payments: payments.map((p) => cloneRecord(p)),
        transfersIn: transfersIn.map((t) => cloneRecord(t)),
        transfersOut: transfersOut.map((t) => cloneRecord(t)),
      };
    },

    async closeSession(orgId, input: CloseSessionRepositoryInput) {
      const session = store.sessions.find(
        (s) => s.orgId === orgId && s.id === input.sessionId
      );
      if (!session) {
        throw new Error(`Sesión de caja no encontrada: ${input.sessionId}`);
      }
      if (session.status === "CLOSED") {
        throw new Error("La sesión de caja ya se encuentra cerrada.");
      }

      const before = toJsonSnapshot(session);
      const sessionPayments = store.payments.filter(
        (p) => p.orgId === orgId && p.sessionId === session.id
      );
      const sessionTransfersIn = store.transfers.filter(
        (t) => t.orgId === orgId && t.toSessionId === session.id
      );
      const sessionTransfersOut = store.transfers.filter(
        (t) => t.orgId === orgId && t.fromSessionId === session.id
      );

      const calcSummary = calculateCashSessionSummary(
        session.openingAmount,
        sessionPayments,
        sessionTransfersIn,
        sessionTransfersOut
      );
      const arqueo = calculateCashArqueo(
        input.expectedAmount ?? calcSummary.expectedBalance,
        input.countedAmount
      );

      const now = new Date().toISOString();
      session.status = "CLOSED";
      session.closedBy = input.actorId;
      session.closedAt = now;
      session.expectedAmount = arqueo.expectedBalance;
      session.countedAmount = arqueo.actualBalance;
      session.differenceAmount = arqueo.difference;
      if (input.notes !== undefined) {
        session.notes = input.notes?.trim() || session.notes;
      }
      session.updatedAt = now;

      appendAudit(store, {
        orgId,
        entityType: "trx_cash_sessions",
        entityId: session.id,
        action: "SESSION_CLOSED",
        actorId: input.actorId,
        beforeData: before,
        afterData: toJsonSnapshot(session),
        createdAt: now,
      });

      return cloneRecord(session);
    },

    async listSessions(orgId, filters?: SessionListFilters) {
      let rows = store.sessions.filter((s) => s.orgId === orgId);
      if (filters?.accountId) {
        rows = rows.filter((s) => s.accountId === filters.accountId);
      }
      if (filters?.status) {
        rows = rows.filter((s) => s.status === filters.status);
      }
      if (filters?.dateFrom) {
        rows = rows.filter((s) => s.openedAt >= filters.dateFrom!);
      }
      if (filters?.dateTo) {
        rows = rows.filter((s) => s.openedAt <= `${filters.dateTo}T23:59:59.999Z`);
      }
      const offset = filters?.offset ?? 0;
      const limit = filters?.limit ?? rows.length;
      return rows.slice(offset, offset + limit).map((s) => cloneRecord(s));
    },

    async createOrderWithPayments(
      orgId,
      input: CreateOrderRepositoryInput,
      totals
    ): Promise<CreateOrderResult> {
      const idem = input.idempotencyKey.trim();
      if (idem.length > 0) {
        const existingOrder = store.orders.find(
          (o) => o.orgId === orgId && o.idempotencyKey === idem
        );
        if (existingOrder) {
          const existingItems = store.orderItems.filter(
            (i) => i.orderId === existingOrder.id
          );
          const existingPayments = store.payments.filter(
            (p) => p.orderId === existingOrder.id
          );
          return {
            order: cloneRecord(existingOrder),
            items: existingItems.map((i) => cloneRecord(i)),
            payments: existingPayments.map((p) => cloneRecord(p)),
            replayedFromIdempotency: true,
          };
        }
      }

      const config = ensureConfig(orgId);
      const computedTotals =
        totals ??
        calculateOrderTotals(input.items, input.globalDiscount ?? 0, config);
      const now = new Date().toISOString();
      const currency = input.currency ?? config.defaultCurrency;
      const code = nextOrderCode(orgId, config.orderCodePrefix);

      const order: TrxOrder = {
        id: nextMockUuid(store, "0rd1"),
        orgId,
        code,
        customerName: input.customerName?.trim() || null,
        customerRefId: input.customerRefId ?? null,
        sellerId: input.sellerId ?? null,
        categoryId: input.categoryId ?? null,
        currency,
        subtotal: computedTotals.subtotal,
        discountTotal: computedTotals.discountTotal,
        taxTotal: computedTotals.taxTotal,
        totalAmount: computedTotals.totalAmount,
        paidAmount: 0,
        balanceDue: computedTotals.totalAmount,
        paymentStatus: "PENDING",
        dueDate: input.dueDate ?? null,
        notes: input.notes?.trim() || null,
        metadata: input.metadata ?? {},
        idempotencyKey: idem || null,
        voidReason: null,
        voidedAt: null,
        voidedBy: null,
        createdBy: input.actorId,
        createdAt: now,
        updatedAt: now,
      };
      store.orders.unshift(order);

      const createdItems: TrxOrderItem[] = input.items.map((item) => {
        const qty = roundMoney(item.quantity);
        const unitPrice = roundMoney(item.unitPrice);
        const disc = roundMoney(item.discountAmount ?? 0);
        const taxRate = config.enableTax
          ? roundMoney(item.taxRate ?? config.defaultTaxRate)
          : 0;
        const lineBase = Math.max(0, roundMoney(qty * unitPrice - disc));
        const taxAmount = roundMoney(lineBase * (taxRate / 100));
        const lineTotal = roundMoney(lineBase + taxAmount);

        const row: TrxOrderItem = {
          id: nextMockUuid(store, "17e1"),
          orgId,
          orderId: order.id,
          itemRefId: item.itemRefId ?? null,
          description: item.description.trim(),
          quantity: qty,
          unitPrice,
          discountAmount: disc,
          taxRate,
          taxAmount,
          lineTotal,
          metadata: item.metadata ?? {},
          createdAt: now,
        };
        store.orderItems.push(row);
        return row;
      });

      const createdPayments: TrxPayment[] = [];
      const initialPayments = input.initialPayments ?? [];
      for (let i = 0; i < initialPayments.length; i += 1) {
        const payInput = initialPayments[i];
        const payResult = registerPaymentInternal(orgId, {
          orderId: order.id,
          accountId: payInput.accountId,
          sessionId: payInput.sessionId ?? input.sessionId ?? null,
          categoryId: input.categoryId ?? null,
          referencePaymentId: null,
          direction: "IN",
          method: payInput.method,
          amount: payInput.amount,
          currency,
          referenceCode: payInput.referenceCode ?? null,
          notes: payInput.notes ?? null,
          idempotencyKey:
            payInput.idempotencyKey?.trim() || `${idem}:p${i + 1}`,
          actorId: input.actorId,
        });
        createdPayments.push(payResult.payment);
      }

      appendAudit(store, {
        orgId,
        entityType: "trx_orders",
        entityId: order.id,
        action: "ORDER_CREATED",
        actorId: input.actorId,
        afterData: toJsonSnapshot(order),
        createdAt: now,
      });

      return {
        order: cloneRecord(order),
        items: createdItems.map((i) => cloneRecord(i)),
        payments: createdPayments.map((p) => cloneRecord(p)),
        replayedFromIdempotency: false,
      };
    },

    async listOrders(orgId, filters?: Omit<OrderListFilters, "orgId">) {
      let rows = store.orders.filter((o) => o.orgId === orgId);
      if (filters?.paymentStatus && filters.paymentStatus.length > 0) {
        const allowed = new Set(filters.paymentStatus);
        rows = rows.filter((o) => allowed.has(o.paymentStatus));
      }
      if (filters?.sellerId) {
        rows = rows.filter((o) => o.sellerId === filters.sellerId);
      }
      if (filters?.customerRefId) {
        rows = rows.filter((o) => o.customerRefId === filters.customerRefId);
      }
      if (filters?.dateFrom) {
        rows = rows.filter((o) => o.createdAt >= filters.dateFrom!);
      }
      if (filters?.dateTo) {
        rows = rows.filter(
          (o) => o.createdAt <= `${filters.dateTo}T23:59:59.999Z`
        );
      }
      if (filters?.search && filters.search.trim().length > 0) {
        const q = filters.search.trim().toLowerCase();
        rows = rows.filter(
          (o) =>
            o.code.toLowerCase().includes(q) ||
            (o.customerName ?? "").toLowerCase().includes(q) ||
            (o.notes ?? "").toLowerCase().includes(q)
        );
      }
      const total = rows.length;
      const offset = filters?.offset ?? 0;
      const limit = filters?.limit ?? 50;
      return {
        items: rows.slice(offset, offset + limit).map((o) => cloneRecord(o)),
        total,
        limit,
        offset,
      };
    },

    async getOrderById(orgId, id): Promise<OrderDetail | null> {
      const order = store.orders.find((o) => o.orgId === orgId && o.id === id);
      if (!order) return null;
      const items = store.orderItems.filter(
        (i) => i.orgId === orgId && i.orderId === order.id
      );
      const payments = store.payments.filter(
        (p) => p.orgId === orgId && p.orderId === order.id
      );
      return {
        order: cloneRecord(order),
        items: items.map((i) => cloneRecord(i)),
        payments: payments.map((p) => cloneRecord(p)),
      };
    },

    async updateOrder(orgId, id, patch: UpdateOrderPatch) {
      const order = store.orders.find((o) => o.orgId === orgId && o.id === id);
      if (!order) {
        throw new Error(`Orden no encontrada: ${id}`);
      }
      const before = toJsonSnapshot(order);
      const now = new Date().toISOString();
      if (patch.customerName !== undefined) {
        order.customerName = patch.customerName?.trim() || null;
      }
      if (patch.customerRefId !== undefined) {
        order.customerRefId = patch.customerRefId;
      }
      if (patch.sellerId !== undefined) order.sellerId = patch.sellerId;
      if (patch.categoryId !== undefined) order.categoryId = patch.categoryId;
      if (patch.dueDate !== undefined) order.dueDate = patch.dueDate;
      if (patch.notes !== undefined) order.notes = patch.notes?.trim() || null;
      if (patch.metadata !== undefined) order.metadata = patch.metadata;
      order.updatedAt = now;

      appendAudit(store, {
        orgId,
        entityType: "trx_orders",
        entityId: order.id,
        action: "ORDER_UPDATED",
        actorId: patch.actorId ?? null,
        beforeData: before,
        afterData: toJsonSnapshot(order),
        createdAt: now,
      });

      return cloneRecord(order);
    },

    async getPaymentById(orgId, paymentId) {
      const payment = store.payments.find(
        (p) => p.orgId === orgId && p.id === paymentId
      );
      return payment ? cloneRecord(payment) : null;
    },

    async listPayments(orgId, filters?: Omit<PaymentListFilters, "orgId">) {
      let rows = store.payments.filter((p) => p.orgId === orgId);
      if (filters?.orderId) {
        rows = rows.filter((p) => p.orderId === filters.orderId);
      }
      if (filters?.accountId) {
        rows = rows.filter((p) => p.accountId === filters.accountId);
      }
      if (filters?.sessionId) {
        rows = rows.filter((p) => p.sessionId === filters.sessionId);
      }
      if (filters?.categoryId) {
        rows = rows.filter((p) => p.categoryId === filters.categoryId);
      }
      if (filters?.direction) {
        rows = rows.filter((p) => p.direction === filters.direction);
      }
      if (filters?.method) {
        rows = rows.filter((p) => p.method === filters.method);
      }
      if (filters?.status) {
        rows = rows.filter((p) => p.status === filters.status);
      }
      if (filters?.dateFrom) {
        rows = rows.filter((p) => p.createdAt >= filters.dateFrom!);
      }
      if (filters?.dateTo) {
        rows = rows.filter(
          (p) => p.createdAt <= `${filters.dateTo}T23:59:59.999Z`
        );
      }
      const total = rows.length;
      const offset = filters?.offset ?? 0;
      const limit = filters?.limit ?? 50;
      return {
        items: rows.slice(offset, offset + limit).map((p) => cloneRecord(p)),
        total,
        limit,
        offset,
      };
    },

    async registerPayment(orgId, input) {
      return registerPaymentInternal(orgId, input);
    },

    async voidPayment(
      orgId,
      paymentId,
      reason,
      actorId
    ): Promise<VoidPaymentResult> {
      const payment = store.payments.find(
        (p) => p.orgId === orgId && p.id === paymentId
      );
      if (!payment) {
        throw new Error(`Pago no encontrado: ${paymentId}`);
      }
      if (payment.status === "VOIDED") {
        throw new Error("El pago ya fue anulado previamente.");
      }

      const config = ensureConfig(orgId);
      if (payment.sessionId) {
        const session = store.sessions.find(
          (s) => s.orgId === orgId && s.id === payment.sessionId
        );
        if (session && session.status === "CLOSED" && !config.allowVoidAfterClose) {
          throw new Error(
            "No se permite anular pagos de una sesión cerrada. Registra un reembolso."
          );
        }
      }

      const before = toJsonSnapshot(payment);
      const now = new Date().toISOString();
      const account = findAccountOrThrow(orgId, payment.accountId);

      account.currentBalance =
        payment.direction === "IN"
          ? roundMoney(account.currentBalance - payment.amount)
          : roundMoney(account.currentBalance + payment.amount);
      account.updatedAt = now;

      payment.status = "VOIDED";
      payment.voidReason = reason.trim();
      payment.voidedAt = now;
      payment.voidedBy = actorId;
      payment.updatedAt = now;

      let updatedOrder: TrxOrder | null = null;
      if (payment.orderId) {
        const order = store.orders.find(
          (o) => o.orgId === orgId && o.id === payment.orderId
        );
        if (order) {
          updatedOrder = recalculateOrderInStore(order);
        }
      }

      appendAudit(store, {
        orgId,
        entityType: "trx_payments",
        entityId: payment.id,
        action: "PAYMENT_VOIDED",
        actorId,
        reason: reason.trim(),
        beforeData: before,
        afterData: toJsonSnapshot(payment),
        createdAt: now,
      });

      return {
        payment: cloneRecord(payment),
        order: updatedOrder ? cloneRecord(updatedOrder) : null,
      };
    },

    async refundPayment(
      orgId,
      paymentId,
      input: RefundPaymentInput
    ): Promise<RegisterPaymentResult> {
      const original = store.payments.find(
        (p) => p.orgId === orgId && p.id === paymentId
      );
      if (!original) {
        throw new Error(`Pago original no encontrado: ${paymentId}`);
      }
      if (original.status === "VOIDED") {
        throw new Error("No se puede reembolsar un pago anulado.");
      }

      return registerPaymentInternal(orgId, {
        orderId: original.orderId,
        accountId: input.accountId ?? original.accountId,
        sessionId: input.sessionId ?? null,
        categoryId: original.categoryId,
        referencePaymentId: original.id,
        direction: "OUT",
        method: input.method ?? original.method,
        amount: input.amount,
        currency: original.currency,
        referenceCode: input.referenceCode ?? null,
        notes: input.notes ?? `Reembolso de pago ${original.referenceCode ?? original.id}`,
        idempotencyKey: input.idempotencyKey,
        actorId: input.actorId,
      });
    },

    async transferBetweenAccounts(
      orgId,
      input: Omit<TransferBetweenAccountsInput, "orgId">
    ): Promise<TransferBetweenAccountsResult> {
      const idem = input.idempotencyKey.trim();
      if (idem.length > 0) {
        const existing = store.transfers.find(
          (t) => t.orgId === orgId && t.idempotencyKey === idem
        );
        if (existing) {
          const fromAcc = findAccountOrThrow(orgId, existing.fromAccountId);
          const toAcc = findAccountOrThrow(orgId, existing.toAccountId);
          return {
            transfer: cloneRecord(existing),
            fromAccountBalance: fromAcc.currentBalance,
            toAccountBalance: toAcc.currentBalance,
            replayedFromIdempotency: true,
          };
        }
      }

      const config = ensureConfig(orgId);
      const fromAcc = findAccountOrThrow(orgId, input.fromAccountId);
      const toAcc = findAccountOrThrow(orgId, input.toAccountId);
      if (!fromAcc.isActive || !toAcc.isActive) {
        throw new Error("Ambas cuentas deben estar activas para transferir.");
      }

      const amount = roundMoney(input.amount);
      const now = new Date().toISOString();

      fromAcc.currentBalance = roundMoney(fromAcc.currentBalance - amount);
      fromAcc.updatedAt = now;
      toAcc.currentBalance = roundMoney(toAcc.currentBalance + amount);
      toAcc.updatedAt = now;

      const transfer: TrxTransfer = {
        id: nextMockUuid(store, "7fa1"),
        orgId,
        fromAccountId: fromAcc.id,
        toAccountId: toAcc.id,
        fromSessionId: input.fromSessionId ?? null,
        toSessionId: input.toSessionId ?? null,
        amount,
        currency: input.currency ?? config.defaultCurrency,
        referenceCode: input.referenceCode?.trim() || null,
        notes: input.notes?.trim() || null,
        idempotencyKey: idem || null,
        createdBy: input.actorId,
        createdAt: now,
      };
      store.transfers.unshift(transfer);

      appendAudit(store, {
        orgId,
        entityType: "trx_transfers",
        entityId: transfer.id,
        action: "TRANSFER_CREATED",
        actorId: input.actorId,
        afterData: toJsonSnapshot(transfer),
        createdAt: now,
      });

      return {
        transfer: cloneRecord(transfer),
        fromAccountBalance: fromAcc.currentBalance,
        toAccountBalance: toAcc.currentBalance,
        replayedFromIdempotency: false,
      };
    },

    async listTransfers(orgId) {
      return store.transfers
        .filter((t) => t.orgId === orgId)
        .map((t) => cloneRecord(t));
    },

    async listReceivables(orgId) {
      return store.orders
        .filter(
          (o) =>
            o.orgId === orgId &&
            (o.paymentStatus === "PENDING" || o.paymentStatus === "PARTIAL") &&
            o.balanceDue > 0
        )
        .map((o) => cloneRecord(o));
    },

    async getDailyReport(orgId, date, accountId): Promise<DailyReportResult> {
      const config = ensureConfig(orgId);
      const dayPrefix = date.slice(0, 10);

      const dayPayments = store.payments.filter(
        (p) =>
          p.orgId === orgId &&
          p.createdAt.slice(0, 10) === dayPrefix &&
          (accountId ? p.accountId === accountId : true)
      );

      const dayTransfersIn = store.transfers.filter(
        (t) =>
          t.orgId === orgId &&
          t.createdAt.slice(0, 10) === dayPrefix &&
          (accountId ? t.toAccountId === accountId : true)
      );
      const dayTransfersOut = store.transfers.filter(
        (t) =>
          t.orgId === orgId &&
          t.createdAt.slice(0, 10) === dayPrefix &&
          (accountId ? t.fromAccountId === accountId : true)
      );

      const dayOrdersCount = store.orders.filter(
        (o) => o.orgId === orgId && o.createdAt.slice(0, 10) === dayPrefix
      ).length;

      const calc = calculateCashSessionSummary(
        0,
        dayPayments,
        dayTransfersIn,
        dayTransfersOut
      );

      return {
        orgId,
        date: dayPrefix,
        accountId: accountId ?? null,
        currency: config.defaultCurrency,
        totalIncome: calc.totalIn,
        totalExpense: calc.totalOut,
        netCashFlow: calc.netOperations,
        transfersIn: calc.transfersIn,
        transfersOut: calc.transfersOut,
        ordersCount: dayOrdersCount,
        paymentsCount: dayPayments.filter((p) => p.status === "POSTED").length,
        byMethod: calc.byMethod,
        payments: dayPayments.map((p) => cloneRecord(p)),
      };
    },

    async getSummaryReport(
      orgId,
      from,
      to,
      accountId
    ): Promise<LedgerSummaryReport> {
      const config = ensureConfig(orgId);
      const fromKey = from.slice(0, 10);
      const toKey = to.slice(0, 10);

      const rangePayments = store.payments.filter((p) => {
        const day = p.createdAt.slice(0, 10);
        return (
          p.orgId === orgId &&
          day >= fromKey &&
          day <= toKey &&
          (accountId ? p.accountId === accountId : true)
        );
      });

      const calc = calculateCashSessionSummary(0, rangePayments, [], []);

      const totalReceivable = store.orders
        .filter(
          (o) =>
            o.orgId === orgId &&
            (o.paymentStatus === "PENDING" || o.paymentStatus === "PARTIAL")
        )
        .reduce((acc, o) => roundMoney(acc + o.balanceDue), 0);

      const filteredAccounts = store.accounts.filter(
        (a) => a.orgId === orgId && (accountId ? a.id === accountId : true)
      );

      return {
        orgId,
        dateFrom: fromKey,
        dateTo: toKey,
        currency: config.defaultCurrency,
        totalIncome: calc.totalIn,
        totalExpense: calc.totalOut,
        netCashFlow: calc.netOperations,
        totalReceivable,
        byMethod: calc.byMethod,
        byAccount: filteredAccounts.map((a) => ({
          accountId: a.id,
          accountName: a.name,
          type: a.type,
          currentBalance: a.currentBalance,
        })),
      };
    },

    async listAuditLog(orgId, filters?: AuditLogListFilters) {
      let rows = store.auditLogs.filter((l) => l.orgId === orgId);
      if (filters?.entityType) {
        rows = rows.filter((l) => l.entityType === filters.entityType);
      }
      if (filters?.entityId) {
        rows = rows.filter((l) => l.entityId === filters.entityId);
      }
      if (filters?.action) {
        rows = rows.filter((l) => l.action === filters.action);
      }
      if (filters?.actorId) {
        rows = rows.filter((l) => l.actorId === filters.actorId);
      }
      if (filters?.dateFrom) {
        rows = rows.filter((l) => l.createdAt >= filters.dateFrom!);
      }
      if (filters?.dateTo) {
        rows = rows.filter(
          (l) => l.createdAt <= `${filters.dateTo}T23:59:59.999Z`
        );
      }
      const offset = filters?.offset ?? 0;
      const limit = filters?.limit ?? 100;
      return rows.slice(offset, offset + limit).map((l) => cloneRecord(l));
    },
  };

  return repository;
}
