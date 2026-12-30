import type { ModuleManifest } from "@/core/registry/types";

export const TRX_CORE_MANIFEST: ModuleManifest = {
  slug: "trx-core",
  name: "Transacciones, Pedidos y Caja",
  shortCode: "TRX",
  version: "1.0.0",
  category: "OPERATIVO",
  summary:
    "Motor transaccional agnóstico a motor SQL para pedidos, pagos mixtos/parciales, sesiones de caja, arqueo, transferencias internas, cuentas por cobrar y auditoría inmutable.",
  minTier: "ESENCIAL",
  monthlyPriceUsd: 120,
  isCore: false,
  dependencies: ["auth-rbac"],
  tables: [
    "trx_config",
    "trx_sequences",
    "trx_accounts",
    "trx_categories",
    "trx_cash_sessions",
    "trx_orders",
    "trx_order_items",
    "trx_payments",
    "trx_transfers",
    "trx_audit_log",
  ],
  endpoints: [
    // --- Nivel ESENCIAL (6 capacidades) ---
    {
      id: "trx-core.orders-create",
      name: "Crear pedido o venta con pago inicial / mixto",
      handler: "trx_create_order_with_payments",
      protocol: "RPC",
      domainGroup: "Órdenes",
      description:
        "Genera código secuencial atómico (TRX-YYYY-XXXX), calcula totales con NUMERIC(14,2), registra ítems y procesa pagos mixtos iniciales con idempotencyKey.",
      minTier: "ESENCIAL",
      requiredPermissions: ["trx:orders.create"],
      playgroundExample: {
        customerName: "Cliente Mostrador",
        idempotencyKey: "ord-demo-0001",
        items: [
          { description: "Servicio estándar", quantity: 2, unitPrice: 150 },
        ],
        initialPayments: [
          { accountId: "acc-caja", method: "CASH", amount: 200 },
          { accountId: "acc-qr", method: "QR", amount: 100 },
        ],
      },
    },
    {
      id: "trx-core.orders-list",
      name: "Listar y filtrar órdenes",
      handler: "listOrders",
      protocol: "SERVER_ACTION",
      domainGroup: "Órdenes",
      description:
        "Consulta órdenes por organización con filtros de estado de pago, rango de fechas, vendedor y búsqueda textual.",
      minTier: "ESENCIAL",
      requiredPermissions: ["trx:orders.read"],
      playgroundExample: {
        paymentStatus: ["PENDING", "PARTIAL"],
        limit: 20,
        offset: 0,
      },
    },
    {
      id: "trx-core.orders-detail",
      name: "Ver detalle de orden, ítems y pagos",
      handler: "getOrderDetail",
      protocol: "SERVER_ACTION",
      domainGroup: "Órdenes",
      description:
        "Recupera la cabecera, líneas de ítems (preparadas para enlace con inv-stock) y movimientos aplicados sobre la orden.",
      minTier: "ESENCIAL",
      requiredPermissions: ["trx:orders.read"],
      playgroundExample: {
        orderCode: "TRX-2026-0001",
      },
    },
    {
      id: "trx-core.payments-register",
      name: "Registrar cobro, abono o egreso",
      handler: "trx_register_payment",
      protocol: "RPC",
      domainGroup: "Pagos",
      description:
        "Inserta un movimiento real IN/OUT con idempotencyKey y recalcula atómicamente paid_amount, balance_due y payment_status en la orden.",
      minTier: "ESENCIAL",
      requiredPermissions: ["trx:payments.create"],
      playgroundExample: {
        orderId: "00000000-0000-0000-0000-000000000001",
        direction: "IN",
        method: "QR",
        amount: 250,
        idempotencyKey: "pay-demo-0001",
      },
    },
    {
      id: "trx-core.accounts-manage",
      name: "Gestionar cajas, cuentas, bancos y QR",
      handler: "manageAccounts",
      protocol: "SERVER_ACTION",
      domainGroup: "Cuentas",
      description:
        "Crea y actualiza cuentas monetarias (CASH, BANK, QR, WALLET) manteniendo trazabilidad de saldos por organización.",
      minTier: "ESENCIAL",
      requiredPermissions: ["trx:accounts.manage"],
      playgroundExample: {
        name: "Caja Principal",
        type: "CASH",
        currency: "BOB",
        openingBalance: 500,
      },
    },
    {
      id: "trx-core.categories-manage",
      name: "Gestionar categorías dinámicas de ingreso/egreso",
      handler: "manageCategories",
      protocol: "SERVER_ACTION",
      domainGroup: "Categorías",
      description:
        "Define categorías personalizadas INCOME / EXPENSE para clasificar ventas, abonos, gastos operativos y movimientos libres.",
      minTier: "ESENCIAL",
      requiredPermissions: ["trx:categories.manage"],
      playgroundExample: {
        kind: "EXPENSE",
        name: "Servicios básicos",
      },
    },

    // --- Nivel CONTROL (6 capacidades) ---
    {
      id: "trx-core.payments-void",
      name: "Anular pago (soft-void) con motivo obligatorio",
      handler: "trx_void_payment",
      protocol: "RPC",
      domainGroup: "Pagos",
      description:
        "Ejecuta anulación lógica sin borrar registros, exige motivo obligatorio, respeta allowVoidAfterClose y recalcula la orden asociada.",
      minTier: "CONTROL",
      requiredPermissions: ["trx:payments.void"],
      playgroundExample: {
        paymentId: "00000000-0000-0000-0000-000000000002",
        reason: "Comprobante duplicado en turno tarde",
      },
    },
    {
      id: "trx-core.sessions-open",
      name: "Abrir sesión o turno de caja",
      handler: "openCashSession",
      protocol: "SERVER_ACTION",
      domainGroup: "Sesiones de Caja",
      description:
        "Inicia una sesión OPEN en una cuenta garantizando por índice único parcial que no existan dos cajas abiertas simultáneamente.",
      minTier: "CONTROL",
      requiredPermissions: ["trx:sessions.open"],
      playgroundExample: {
        accountId: "acc-caja",
        openingAmount: 300,
      },
    },
    {
      id: "trx-core.sessions-close",
      name: "Cerrar y arquear caja",
      handler: "closeCashSession",
      protocol: "SERVER_ACTION",
      domainGroup: "Sesiones de Caja",
      description:
        "Compara saldo esperado frente al monto contado físico, calcula la diferencia exacta y sella el turno como CLOSED.",
      minTier: "CONTROL",
      requiredPermissions: ["trx:sessions.close"],
      playgroundExample: {
        sessionId: "00000000-0000-0000-0000-000000000003",
        countedAmount: 1450,
        notes: "Arqueo conforme sin novedades.",
      },
    },
    {
      id: "trx-core.transfers-create",
      name: "Transferencia interna entre cuentas",
      handler: "trx_transfer_between_accounts",
      protocol: "RPC",
      domainGroup: "Transferencias",
      description:
        "Mueve saldo de forma atómica entre dos cuentas distintas bloqueando filas en orden determinista sin inflar ingresos ni egresos.",
      minTier: "CONTROL",
      requiredPermissions: ["trx:transfers.create"],
      playgroundExample: {
        fromAccountId: "acc-caja",
        toAccountId: "acc-banco",
        amount: 1000,
        idempotencyKey: "trf-demo-0001",
      },
    },
    {
      id: "trx-core.receivables-list",
      name: "Cuentas por cobrar y vencimientos",
      handler: "listReceivables",
      protocol: "SERVER_ACTION",
      domainGroup: "Cobranzas",
      description:
        "Consolida órdenes en estado PENDING o PARTIAL con balance_due y fecha de vencimiento (due_date) para seguimiento de mora.",
      minTier: "CONTROL",
      requiredPermissions: ["trx:receivables.read"],
      playgroundExample: {
        includeOverdueOnly: true,
      },
    },
    {
      id: "trx-core.daily-summary",
      name: "Resumen diario de caja y métodos de pago",
      handler: "getDailySummary",
      protocol: "SERVER_ACTION",
      domainGroup: "Reportes",
      description:
        "Calcula ingresos netos, egresos, flujo de caja y desglose exacto por CASH, QR, TRANSFER y CARD.",
      minTier: "CONTROL",
      requiredPermissions: ["trx:reports.read"],
      playgroundExample: {
        dateFrom: "2026-12-01",
        dateTo: "2026-12-31",
      },
    },

    // --- Nivel PRO (4 capacidades) ---
    {
      id: "trx-core.payments-refund",
      name: "Registrar reembolso vinculado a pago origen",
      handler: "trx_register_payment",
      protocol: "RPC",
      domainGroup: "Pagos",
      description:
        "Emite una devolución OUT enlazada mediante reference_payment_id manteniendo la integridad del historial y recalculando el saldo de la orden.",
      minTier: "PRO",
      requiredPermissions: ["trx:payments.refund"],
      playgroundExample: {
        direction: "OUT",
        referencePaymentId: "00000000-0000-0000-0000-000000000004",
        method: "TRANSFER",
        amount: 150,
        idempotencyKey: "ref-demo-0001",
      },
    },
    {
      id: "trx-core.config-manage",
      name: "Configuración operativa por organización",
      handler: "updateTrxConfig",
      protocol: "SERVER_ACTION",
      domainGroup: "Configuración",
      description:
        "Administra switches granulares en trx_config: pagos parciales, sesión obligatoria, anulación post-cierre, impuestos, moneda y prefijo.",
      minTier: "PRO",
      requiredPermissions: ["trx:config.manage"],
      playgroundExample: {
        allowPartialPayments: true,
        requireOpenSession: true,
        enableTax: false,
        orderCodePrefix: "TRX",
      },
    },
    {
      id: "trx-core.audit-log",
      name: "Bitácora inmutable de auditoría",
      handler: "listAuditLogs",
      protocol: "SERVER_ACTION",
      domainGroup: "Auditoría",
      description:
        "Inspecciona cambios históricos antes/después (before_data, after_data), motivo y actor_id en todas las mutaciones financieras.",
      minTier: "PRO",
      requiredPermissions: ["trx:audit.read"],
      playgroundExample: {
        entityType: "trx_payments",
        limit: 50,
      },
    },
    {
      id: "trx-core.export-ledger",
      name: "Exportación consolidada de movimientos y arqueos",
      handler: "exportLedgerReport",
      protocol: "HTTP_GET",
      domainGroup: "Reportes",
      description:
        "Genera salidas estructuradas de libro diario, pagos, transferencias internas y cierres de sesión listas para Excel o contabilidad.",
      minTier: "PRO",
      requiredPermissions: ["trx:reports.export"],
      playgroundExample: {
        format: "csv",
        dateFrom: "2026-12-01",
        dateTo: "2026-12-31",
      },
    },
  ],
};

export const TRX_CORE_ID = "trx-core" as const;
export const TRX_CORE_VERSION = "1.0.0" as const;
export const TRX_CORE_NAME = "Transacciones, Pedidos y Caja" as const;
