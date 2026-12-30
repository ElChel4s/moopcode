"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  FileCode2,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import {
  closeTrxSessionAction,
  createTrxAccountAction,
  createTrxCategoryAction,
  createTrxOrderWithPaymentsAction,
  getTrxConfigAction,
  getTrxDailyReportAction,
  getTrxOrderByIdAction,
  getTrxSummaryReportAction,
  listTrxAuditLogAction,
  listTrxOrdersAction,
  listTrxReceivablesAction,
  openTrxSessionAction,
  refundTrxPaymentAction,
  registerTrxPaymentAction,
  resetTrxMockStateAction,
  transferTrxBetweenAccountsAction,
  updateTrxAccountAction,
  updateTrxCategoryAction,
  upsertTrxConfigAction,
  voidTrxPaymentAction,
} from "../actions";
import {
  DEFAULT_TRX_CONFIG,
  TRX_CORE_MANIFEST,
  type AccountType,
  type CategoryKind,
  type CreateOrderItemInput,
  type InitialPaymentInput,
  type OrderPaymentStatus,
  type PaymentDirection,
  type PaymentMethod,
  type TrxAuditAction,
  type TrxAuditEntityType,
  type TrxConfig,
  type TrxConfigRecord,
  type TrxCurrency,
} from "../client";
import type { TrxServiceResult } from "../server/service";

export type TrxLabTabId = "sandbox" | "commercial" | "sql";

export interface TrxSqlBundle {
  schema: string;
  rpc: string;
  rls: string;
}

export interface TrxLabViewProps {
  sqlFiles?: TrxSqlBundle;
  controlledTab?: TrxLabTabId;
  onTabChange?: (tab: TrxLabTabId) => void;
  onNotify?: (message: string) => void;
  onCopy?: (text: string, successMsg: string) => void;
}

type HttpMethod = "GET" | "POST" | "PATCH";
type TierLabel = "Esencial" | "Control" | "Pro";
type SqlFileKey = "schema" | "rpc" | "rls";

interface EndpointGroupMeta {
  id: string;
  title: string;
  subtitle: string;
}

interface EndpointSpec {
  id: string;
  groupId: string;
  method: HttpMethod;
  path: string;
  actionName: string;
  title: string;
  summary: string;
  tier: TierLabel;
  permissions: readonly string[];
  validationRules: readonly string[];
  defaultPayload: Record<string, unknown>;
  presets?: readonly {
    label: string;
    payload: Record<string, unknown>;
  }[];
  execute: (
    payload: Record<string, unknown>
  ) => Promise<TrxServiceResult<unknown>>;
}

interface ExecutionResultState {
  statusCode: number;
  statusText: string;
  ok: boolean;
  latencyMs: number;
  body: string;
  note?: string;
}

// IDs semilla reales de src/modules/trx-core/adapters/mock.ts
const SEED_IDS = {
  cashMain: "00000000-acc1-4000-8000-000000000001",
  qrBank: "00000000-acc1-4000-8000-000000000002",
  pettyCash: "00000000-acc1-4000-8000-000000000003",
  catSales: "00000000-ca71-4000-8000-000000000001",
  catExpense: "00000000-ca71-4000-8000-000000000004",
  openSession: "00000000-5e51-4000-8000-000000000001",
  orderPaid: "00000000-0rd1-4000-8000-000000000001",
  orderPartial: "00000000-0rd1-4000-8000-000000000002",
  payCash1: "00000000-ba71-4000-8000-000000000001",
  payQr1: "00000000-ba71-4000-8000-000000000002",
  payCash2: "00000000-ba71-4000-8000-000000000003",
} as const;

const ENDPOINT_GROUPS: readonly EndpointGroupMeta[] = [
  {
    id: "accounts",
    title: "Cajas y Cuentas",
    subtitle: "Cuentas monetarias, categorías dinámicas y switches TRX_CONFIG",
  },
  {
    id: "sessions",
    title: "Turnos y Arqueo",
    subtitle: "Apertura exclusiva por cuenta y cierre con arqueo autoritativo",
  },
  {
    id: "orders",
    title: "Órdenes y Pedidos",
    subtitle: "Creación con pago mixto, consulta, detalle y cuentas por cobrar",
  },
  {
    id: "payments",
    title: "Pagos, Transferencias y Reembolsos",
    subtitle: "Movimientos IN/OUT, soft-void auditable, reembolsos y traslados",
  },
  {
    id: "reports",
    title: "Reportes y Auditoría",
    subtitle: "Resumen diario, bitácora inmutable y exportación consolidada",
  },
];

const DEFAULT_SQL_FALLBACK: TrxSqlBundle = {
  schema:
    "-- Ejecuta src/modules/trx-core/sql/001_schema.sql para crear las 10 tablas trx_* con NUMERIC(14,2).",
  rpc: "-- Ejecuta src/modules/trx-core/sql/002_rpc.sql para instalar las 5 funciones atómicas PL/pgSQL.",
  rls: "-- Ejecuta src/modules/trx-core/sql/003_rls.sql para activar Row Level Security en las 10 tablas trx_*.",
};

const CONFIG_SWITCHES: readonly {
  key: keyof Pick<
    TrxConfig,
    | "allowPartialPayments"
    | "requireOpenSession"
    | "allowVoidAfterClose"
    | "enableSellerTracking"
    | "enableTax"
  >;
  label: string;
  description: string;
}[] = [
  {
    key: "allowPartialPayments",
    label: "Permitir pagos parciales y abonos",
    description:
      "Si se desactiva, POST /api/trx/orders exige cubrir el 100% del total en initialPayments[] y POST /api/trx/payments exige saldar el balanceDue completo.",
  },
  {
    key: "requireOpenSession",
    label: "Exigir turno de caja abierto",
    description:
      "Bloquea órdenes y pagos sin sessionId vinculado a una sesión en estado OPEN.",
  },
  {
    key: "allowVoidAfterClose",
    label: "Permitir anulación tras cierre de caja",
    description:
      "Cuando está apagado, POST /api/trx/payments/:id/void devuelve 409 Conflict en turnos cerrados y sugiere usar refund.",
  },
  {
    key: "enableSellerTracking",
    label: "Seguimiento de vendedor responsable",
    description:
      "Habilita trazabilidad de sellerId en órdenes para reportes y comisiones por operador.",
  },
  {
    key: "enableTax",
    label: "Cálculo automático de impuestos",
    description:
      "Aplica defaultTaxRate sobre la base imponible neta en el recálculo de servidor de POST /api/trx/orders.",
  },
];

// -----------------------------------------------------------------------------
// Helpers de tipado seguro y mapeo HTTP
// -----------------------------------------------------------------------------
function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function asNullableString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : null;
}

function asNumber(value: unknown, fallback = 0): number {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function asOptionalNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) ? num : undefined;
}

function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function mapErrorToHttpStatus(code: string): { status: number; text: string } {
  if (code.endsWith("_NOT_FOUND")) {
    return { status: 404, text: "Not Found" };
  }
  const conflictCodes = new Set([
    "SESSION_ALREADY_OPEN",
    "SESSION_ALREADY_CLOSED",
    "PAYMENT_ALREADY_VOIDED",
    "ORDER_VOIDED",
    "VOID_AFTER_CLOSE_NOT_ALLOWED",
    "REFUND_EXCEEDS_PAYMENT",
  ]);
  if (conflictCodes.has(code)) {
    return { status: 409, text: "Conflict" };
  }
  return { status: 400, text: "Bad Request" };
}

function getMethodBadgeClasses(method: HttpMethod): string {
  switch (method) {
    case "GET":
      return "bg-[#1B4D6E] text-white";
    case "POST":
      return "bg-[#1E6F5C] text-white";
    case "PATCH":
      return "bg-[#832158] text-white";
  }
}

function getTierBadgeClasses(tier: TierLabel): string {
  switch (tier) {
    case "Esencial":
      return "bg-[#1E6F5C]/12 text-[#1E6F5C] border-[#1E6F5C]/25";
    case "Control":
      return "bg-[#1B4D6E]/12 text-[#1B4D6E] border-[#1B4D6E]/25";
    case "Pro":
      return "bg-[#832158]/10 text-[#832158] border-[#832158]/25";
  }
}

function getGroupBorderAccent(method: HttpMethod): string {
  switch (method) {
    case "GET":
      return "border-[#1B4D6E]/25 bg-[#1B4D6E]/[0.03]";
    case "POST":
      return "border-[#1E6F5C]/25 bg-[#1E6F5C]/[0.03]";
    case "PATCH":
      return "border-[#832158]/25 bg-[#832158]/[0.03]";
  }
}

function buildTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function buildMonthStartIso(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

// -----------------------------------------------------------------------------
// Catálogo completo de las 16 rutas / acciones lógicas de trx-core
// -----------------------------------------------------------------------------
function buildEndpointSpecs(): readonly EndpointSpec[] {
  const today = buildTodayIso();
  const monthStart = buildMonthStartIso();

  return [
    // --- Grupo 1: Cajas y Cuentas (3) ---
    {
      id: "trx-core.accounts-manage",
      groupId: "accounts",
      method: "POST",
      path: "/api/trx/accounts",
      actionName: "createTrxAccountAction / updateTrxAccountAction",
      title: "Crear o actualizar cuenta monetaria",
      summary:
        "Registra cajas físicas, cuentas bancarias, QR o billeteras. Si incluye `id`, actualiza la cuenta existente.",
      tier: "Esencial",
      permissions: ["trx:accounts.manage"],
      validationRules: [
        "`name` obligatorio y no vacío.",
        "`type`: `CASH` | `BANK` | `QR` | `WALLET`.",
        "Si se envía `id`, ejecuta `updateTrxAccountAction`.",
      ],
      defaultPayload: {
        name: "Caja Sucursal Norte",
        type: "CASH",
        currency: "BOB",
        openingBalance: 350,
      },
      execute: async (payload) => {
        const id = asOptionalString(payload.id);
        if (id) {
          return updateTrxAccountAction(id, {
            name: asOptionalString(payload.name),
            type: asOptionalString(payload.type) as AccountType | undefined,
            currency: asOptionalString(payload.currency) as
              | TrxCurrency
              | undefined,
            isActive: asBoolean(payload.isActive),
          });
        }
        return createTrxAccountAction({
          name: asString(payload.name),
          type: (asOptionalString(payload.type) ?? "CASH") as AccountType,
          currency: asOptionalString(payload.currency) as
            | TrxCurrency
            | undefined,
          openingBalance: asOptionalNumber(payload.openingBalance) ?? 0,
        });
      },
    },
    {
      id: "trx-core.categories-manage",
      groupId: "accounts",
      method: "POST",
      path: "/api/trx/categories",
      actionName: "createTrxCategoryAction / updateTrxCategoryAction",
      title: "Crear o actualizar categoría",
      summary:
        "Define categorías dinámicas `INCOME` o `EXPENSE`. Si incluye `id`, actualiza la categoría existente.",
      tier: "Esencial",
      permissions: ["trx:categories.manage"],
      validationRules: [
        "`name` obligatorio; no duplica nombre+tipo dentro de la misma organización.",
        "`kind`: `INCOME` | `EXPENSE`.",
      ],
      defaultPayload: {
        kind: "EXPENSE",
        name: "Servicios básicos",
        description: "Energía eléctrica, agua e internet operativo",
      },
      execute: async (payload) => {
        const id = asOptionalString(payload.id);
        if (id) {
          return updateTrxCategoryAction(id, {
            name: asOptionalString(payload.name),
            description:
              payload.description === null
                ? null
                : asOptionalString(payload.description),
            isActive: asBoolean(payload.isActive),
          });
        }
        return createTrxCategoryAction({
          kind: (asOptionalString(payload.kind) ?? "EXPENSE") as CategoryKind,
          name: asString(payload.name),
          description: asNullableString(payload.description),
        });
      },
    },
    {
      id: "trx-core.config-manage",
      groupId: "accounts",
      method: "PATCH",
      path: "/api/trx/config",
      actionName: "upsertTrxConfigAction",
      title: "Actualizar configuración TRX_CONFIG",
      summary:
        "Actualiza los interruptores operativos por organización sincronizados con la pestaña Matriz Comercial.",
      tier: "Pro",
      permissions: ["trx:config.manage"],
      validationRules: [
        "`defaultTaxRate` entre `0` y `100`.",
        "`orderCodePrefix` entre 2 y 10 caracteres.",
      ],
      defaultPayload: {
        allowPartialPayments: true,
        requireOpenSession: false,
        allowVoidAfterClose: false,
        enableSellerTracking: true,
        enableTax: false,
        defaultTaxRate: 13,
        orderCodePrefix: "TRX",
      },
      execute: async (payload) => {
        return upsertTrxConfigAction({
          allowPartialPayments: asBoolean(payload.allowPartialPayments),
          requireOpenSession: asBoolean(payload.requireOpenSession),
          allowVoidAfterClose: asBoolean(payload.allowVoidAfterClose),
          enableSellerTracking: asBoolean(payload.enableSellerTracking),
          enableTax: asBoolean(payload.enableTax),
          defaultTaxRate: asOptionalNumber(payload.defaultTaxRate),
          defaultCurrency: asOptionalString(payload.defaultCurrency) as
            | TrxCurrency
            | undefined,
          orderCodePrefix: asOptionalString(payload.orderCodePrefix),
        });
      },
    },

    // --- Grupo 2: Turnos y Arqueo (2) ---
    {
      id: "trx-core.sessions-open",
      groupId: "sessions",
      method: "POST",
      path: "/api/trx/sessions/open",
      actionName: "openTrxSessionAction",
      title: "Abrir sesión o turno de caja",
      summary:
        "Inicia un turno `OPEN` garantizando que no existan 2 sesiones abiertas en la misma `accountId`.",
      tier: "Control",
      permissions: ["trx:sessions.open"],
      validationRules: [
        "Devuelve `409 Conflict` (`SESSION_ALREADY_OPEN`) si la cuenta ya tiene turno abierto.",
        "`openingAmount >= 0`.",
      ],
      defaultPayload: {
        accountId: SEED_IDS.pettyCash,
        openingAmount: 400,
        notes: "Apertura turno tarde — Caja Chica",
      },
      execute: async (payload) =>
        openTrxSessionAction({
          accountId: asString(payload.accountId),
          openingAmount: asNumber(payload.openingAmount, 0),
          notes: asNullableString(payload.notes),
        }),
    },
    {
      id: "trx-core.sessions-close",
      groupId: "sessions",
      method: "POST",
      path: "/api/trx/sessions/:id/close",
      actionName: "closeTrxSessionAction",
      title: "Cerrar caja y ejecutar arqueo",
      summary:
        "Recalcula `expectedBalance` en servidor desde movimientos y transferencias reales y calcula `difference` (`BALANCED` | `OVERAGE` | `SHORTAGE`).",
      tier: "Control",
      permissions: ["trx:sessions.close"],
      validationRules: [
        "Requiere `sessionId` en estado `OPEN` y `actualBalance >= 0`.",
        "Ignora cualquier `expectedBalance` enviado desde cliente.",
      ],
      defaultPayload: {
        sessionId: SEED_IDS.openSession,
        actualBalance: 1045,
        notes: "Arqueo de cierre turno mañana conforme",
      },
      execute: async (payload) =>
        closeTrxSessionAction({
          sessionId: asString(payload.sessionId),
          actualBalance: asNumber(payload.actualBalance, -1),
          notes: asNullableString(payload.notes),
        }),
    },

    // --- Grupo 3: Órdenes y Pedidos (4) ---
    {
      id: "trx-core.orders-create",
      groupId: "orders",
      method: "POST",
      path: "/api/trx/orders",
      actionName: "createTrxOrderWithPaymentsAction",
      title: "Crear orden con pagos mixtos iniciales",
      summary:
        "Genera código secuencial `TRX-YYYY-XXXX`, recalcula totales en servidor y procesa `initialPayments[]` de forma idempotente.",
      tier: "Esencial",
      permissions: ["trx:orders.create"],
      validationRules: [
        "Requiere mínimo 1 ítem (`quantity > 0`, `unitPrice >= 0`) e `idempotencyKey` no vacío.",
        "Respeta `allowPartialPayments`, `requireOpenSession` y `enableTax` de `TRX_CONFIG`.",
        "Reenviar la misma `idempotencyKey` devuelve `replayedFromIdempotency: true` sin duplicar.",
      ],
      defaultPayload: {
        customerName: "Comercial El Prado",
        categoryId: SEED_IDS.catSales,
        sessionId: SEED_IDS.openSession,
        idempotencyKey: "ord-swagger-mix-001",
        notes: "Venta con pago mixto Efectivo + QR",
        items: [
          {
            description: "Paquete operativo estándar",
            quantity: 2,
            unitPrice: 250,
            discountAmount: 20,
          },
          {
            description: "Instalación en sitio",
            quantity: 1,
            unitPrice: 120,
            discountAmount: 0,
          },
        ],
        initialPayments: [
          {
            accountId: SEED_IDS.cashMain,
            sessionId: SEED_IDS.openSession,
            method: "CASH",
            amount: 350,
          },
          {
            accountId: SEED_IDS.qrBank,
            method: "QR",
            amount: 250,
          },
        ],
      },
      presets: [
        {
          label: "Pago mixto completo",
          payload: {
            customerName: "Comercial El Prado",
            categoryId: SEED_IDS.catSales,
            sessionId: SEED_IDS.openSession,
            idempotencyKey: "ord-swagger-mix-001",
            notes: "Venta con pago mixto Efectivo + QR",
            items: [
              {
                description: "Paquete operativo estándar",
                quantity: 2,
                unitPrice: 250,
                discountAmount: 20,
              },
              {
                description: "Instalación en sitio",
                quantity: 1,
                unitPrice: 120,
                discountAmount: 0,
              },
            ],
            initialPayments: [
              {
                accountId: SEED_IDS.cashMain,
                sessionId: SEED_IDS.openSession,
                method: "CASH",
                amount: 350,
              },
              {
                accountId: SEED_IDS.qrBank,
                method: "QR",
                amount: 250,
              },
            ],
          },
        },
        {
          label: "Abono parcial (prueba switch)",
          payload: {
            customerName: "Taller Central",
            categoryId: SEED_IDS.catSales,
            sessionId: SEED_IDS.openSession,
            idempotencyKey: "ord-swagger-partial-002",
            notes: "Anticipo del 40% para probar allowPartialPayments",
            items: [
              {
                description: "Contrato mensual de soporte",
                quantity: 1,
                unitPrice: 500,
                discountAmount: 0,
              },
            ],
            initialPayments: [
              {
                accountId: SEED_IDS.cashMain,
                sessionId: SEED_IDS.openSession,
                method: "CASH",
                amount: 200,
              },
            ],
          },
        },
      ],
      execute: async (payload) => {
        const rawItems = Array.isArray(payload.items) ? payload.items : [];
        const rawPayments = Array.isArray(payload.initialPayments)
          ? payload.initialPayments
          : [];

        const items: CreateOrderItemInput[] = rawItems.map((entry) => {
          const obj = (entry ?? {}) as Record<string, unknown>;
          return {
            description: asString(obj.description),
            quantity: asNumber(obj.quantity, 0),
            unitPrice: asNumber(obj.unitPrice, 0),
            discountAmount: asOptionalNumber(obj.discountAmount),
            taxRate: asOptionalNumber(obj.taxRate),
          };
        });

        const initialPayments: InitialPaymentInput[] = rawPayments.map(
          (entry) => {
            const obj = (entry ?? {}) as Record<string, unknown>;
            return {
              accountId: asString(obj.accountId),
              sessionId: asNullableString(obj.sessionId),
              method: (asOptionalString(obj.method) ?? "CASH") as PaymentMethod,
              amount: asNumber(obj.amount, 0),
              referenceCode: asNullableString(obj.referenceCode),
              notes: asNullableString(obj.notes),
              idempotencyKey: asOptionalString(obj.idempotencyKey),
            };
          }
        );

        return createTrxOrderWithPaymentsAction({
          customerName: asNullableString(payload.customerName),
          customerRefId: asNullableString(payload.customerRefId),
          sellerId: asNullableString(payload.sellerId),
          categoryId: asNullableString(payload.categoryId),
          sessionId: asNullableString(payload.sessionId),
          globalDiscount: asOptionalNumber(payload.globalDiscount),
          dueDate: asNullableString(payload.dueDate),
          notes: asNullableString(payload.notes),
          idempotencyKey: asString(payload.idempotencyKey),
          items,
          initialPayments,
        });
      },
    },
    {
      id: "trx-core.orders-list",
      groupId: "orders",
      method: "GET",
      path: "/api/trx/orders",
      actionName: "listTrxOrdersAction",
      title: "Listar y filtrar órdenes",
      summary:
        "Consulta órdenes paginadas filtrables por `paymentStatus`, texto de búsqueda y rango de fechas.",
      tier: "Esencial",
      permissions: ["trx:orders.read"],
      validationRules: [
        "Soporta filtro `paymentStatus`: `PENDING`, `PARTIAL`, `PAID`, `VOIDED`.",
      ],
      defaultPayload: {
        paymentStatus: ["PENDING", "PARTIAL", "PAID"],
        search: "",
        limit: 20,
        offset: 0,
      },
      execute: async (payload) => {
        const statuses = Array.isArray(payload.paymentStatus)
          ? (payload.paymentStatus.filter(
              (s): s is string => typeof s === "string"
            ) as OrderPaymentStatus[])
          : undefined;
        return listTrxOrdersAction({
          paymentStatus: statuses,
          search: asOptionalString(payload.search),
          dateFrom: asOptionalString(payload.dateFrom),
          dateTo: asOptionalString(payload.dateTo),
          limit: asOptionalNumber(payload.limit) ?? 20,
          offset: asOptionalNumber(payload.offset) ?? 0,
        });
      },
    },
    {
      id: "trx-core.orders-detail",
      groupId: "orders",
      method: "GET",
      path: "/api/trx/orders/:id",
      actionName: "getTrxOrderByIdAction",
      title: "Ver detalle completo de orden",
      summary:
        "Devuelve cabecera, `items[]` y `payments[]` asociados a una orden específica.",
      tier: "Esencial",
      permissions: ["trx:orders.read"],
      validationRules: ["Devuelve `404 Not Found` si `orderId` no existe."],
      defaultPayload: {
        orderId: SEED_IDS.orderPaid,
      },
      execute: async (payload) =>
        getTrxOrderByIdAction(asString(payload.orderId)),
    },
    {
      id: "trx-core.receivables-list",
      groupId: "orders",
      method: "GET",
      path: "/api/trx/receivables",
      actionName: "listTrxReceivablesAction",
      title: "Listar cuentas por cobrar",
      summary:
        "Consolida órdenes activas en estado `PENDING` o `PARTIAL` con `balanceDue > 0`.",
      tier: "Control",
      permissions: ["trx:receivables.read"],
      validationRules: ["No requiere parámetros obligatorios."],
      defaultPayload: {},
      execute: async () => listTrxReceivablesAction(),
    },

    // --- Grupo 4: Pagos, Transferencias y Reembolsos (4) ---
    {
      id: "trx-core.payments-register",
      groupId: "payments",
      method: "POST",
      path: "/api/trx/payments",
      actionName: "registerTrxPaymentAction",
      title: "Registrar cobro, abono o gasto",
      summary:
        "Inserta un movimiento real `IN`/`OUT` con `idempotencyKey`, actualiza la cuenta y recalcula la orden asociada.",
      tier: "Esencial",
      permissions: ["trx:payments.create"],
      validationRules: [
        "Requiere `amount > 0` e `idempotencyKey` no vacío.",
        "Bloquea sobrepagos (`amount > balanceDue`) y órdenes `VOIDED`.",
        "Respeta `allowPartialPayments` y `requireOpenSession`.",
      ],
      defaultPayload: {
        orderId: SEED_IDS.orderPartial,
        accountId: SEED_IDS.qrBank,
        direction: "IN",
        method: "QR",
        amount: 200,
        referenceCode: "QR-77120",
        notes: "Abono parcial desde Swagger Explorer",
        idempotencyKey: "pay-swagger-001",
      },
      presets: [
        {
          label: "Abono parcial (200 Bs.)",
          payload: {
            orderId: SEED_IDS.orderPartial,
            accountId: SEED_IDS.qrBank,
            direction: "IN",
            method: "QR",
            amount: 200,
            referenceCode: "QR-77120",
            notes: "Abono parcial desde Swagger Explorer",
            idempotencyKey: "pay-swagger-001",
          },
        },
        {
          label: "Gasto operativo (OUT)",
          payload: {
            orderId: null,
            accountId: SEED_IDS.cashMain,
            sessionId: SEED_IDS.openSession,
            categoryId: SEED_IDS.catExpense,
            direction: "OUT",
            method: "CASH",
            amount: 65,
            referenceCode: "EGR-SWAG-01",
            notes: "Mensajería urbana",
            idempotencyKey: "pay-swagger-out-002",
          },
        },
      ],
      execute: async (payload) =>
        registerTrxPaymentAction({
          orderId: asNullableString(payload.orderId),
          accountId: asString(payload.accountId),
          sessionId: asNullableString(payload.sessionId),
          categoryId: asNullableString(payload.categoryId),
          direction: (asOptionalString(payload.direction) ??
            "IN") as PaymentDirection,
          method: (asOptionalString(payload.method) ?? "CASH") as PaymentMethod,
          amount: asNumber(payload.amount, 0),
          referenceCode: asNullableString(payload.referenceCode),
          notes: asNullableString(payload.notes),
          idempotencyKey: asString(payload.idempotencyKey),
        }),
    },
    {
      id: "trx-core.payments-void",
      groupId: "payments",
      method: "POST",
      path: "/api/trx/payments/:id/void",
      actionName: "voidTrxPaymentAction",
      title: "Anular pago (Soft-Void)",
      summary:
        "Marca el pago como `VOIDED` sin borrarlo, revierte saldo de cuenta y recalcula la orden asociada.",
      tier: "Control",
      permissions: ["trx:payments.void"],
      validationRules: [
        "`reason` obligatorio con al menos 5 caracteres.",
        "Bloquea doble anulación (`PAYMENT_ALREADY_VOIDED`).",
        "Bloquea si la sesión está `CLOSED` y `allowVoidAfterClose` es `false`.",
      ],
      defaultPayload: {
        paymentId: SEED_IDS.payCash2,
        reason: "Comprobante duplicado en turno mañana",
      },
      execute: async (payload) =>
        voidTrxPaymentAction(
          asString(payload.paymentId),
          asString(payload.reason)
        ),
    },
    {
      id: "trx-core.payments-refund",
      groupId: "payments",
      method: "POST",
      path: "/api/trx/payments/:id/refund",
      actionName: "refundTrxPaymentAction",
      title: "Emitir reembolso vinculado",
      summary:
        "Crea un movimiento `OUT` enlazado por `referencePaymentId` al pago original `IN`, manteniendo historial intacto.",
      tier: "Pro",
      permissions: ["trx:payments.refund"],
      validationRules: [
        "El pago origen debe ser `IN` y estar `POSTED`.",
        "El monto no puede superar el importe del pago original.",
        "Requiere `idempotencyKey`.",
      ],
      defaultPayload: {
        paymentId: SEED_IDS.payQr1,
        accountId: SEED_IDS.qrBank,
        method: "TRANSFER",
        amount: 100,
        referenceCode: "REF-SWAG-01",
        notes: "Devolución parcial acordada con cliente",
        idempotencyKey: "refund-swagger-001",
      },
      execute: async (payload) =>
        refundTrxPaymentAction(asString(payload.paymentId), {
          accountId: asOptionalString(payload.accountId),
          sessionId: asNullableString(payload.sessionId),
          method: asOptionalString(payload.method) as PaymentMethod | undefined,
          amount: asNumber(payload.amount, 0),
          referenceCode: asNullableString(payload.referenceCode),
          notes: asNullableString(payload.notes),
          idempotencyKey: asString(payload.idempotencyKey),
        }),
    },
    {
      id: "trx-core.transfers-create",
      groupId: "payments",
      method: "POST",
      path: "/api/trx/transfers",
      actionName: "transferTrxBetweenAccountsAction",
      title: "Transferir entre cuentas internas",
      summary:
        "Mueve saldo entre dos cuentas distintas sin inflar totales de ingresos ni gastos operativos.",
      tier: "Control",
      permissions: ["trx:transfers.create"],
      validationRules: [
        "`fromAccountId` debe ser distinto a `toAccountId`.",
        "`amount > 0` e `idempotencyKey` no vacío.",
      ],
      defaultPayload: {
        fromAccountId: SEED_IDS.cashMain,
        toAccountId: SEED_IDS.pettyCash,
        fromSessionId: SEED_IDS.openSession,
        amount: 120,
        referenceCode: "TRF-SWAG-01",
        notes: "Reposición de caja chica",
        idempotencyKey: "trf-swagger-001",
      },
      execute: async (payload) =>
        transferTrxBetweenAccountsAction({
          fromAccountId: asString(payload.fromAccountId),
          toAccountId: asString(payload.toAccountId),
          fromSessionId: asNullableString(payload.fromSessionId),
          toSessionId: asNullableString(payload.toSessionId),
          amount: asNumber(payload.amount, 0),
          referenceCode: asNullableString(payload.referenceCode),
          notes: asNullableString(payload.notes),
          idempotencyKey: asString(payload.idempotencyKey),
        }),
    },

    // --- Grupo 5: Reportes y Auditoría (3) ---
    {
      id: "trx-core.daily-summary",
      groupId: "reports",
      method: "GET",
      path: "/api/trx/reports/daily",
      actionName: "getTrxDailyReportAction",
      title: "Obtener resumen diario de caja",
      summary:
        "Devuelve ingresos, egresos, flujo neto, transferencias y desglose por `CASH`, `QR`, `TRANSFER` y `CARD`.",
      tier: "Control",
      permissions: ["trx:reports.read"],
      validationRules: [
        "`date` en formato `YYYY-MM-DD`.",
        "`accountId` opcional para filtrar por una sola cuenta.",
      ],
      defaultPayload: {
        date: today,
        accountId: "",
      },
      execute: async (payload) =>
        getTrxDailyReportAction(
          asOptionalString(payload.date) ?? today,
          asOptionalString(payload.accountId)
        ),
    },
    {
      id: "trx-core.audit-log",
      groupId: "reports",
      method: "GET",
      path: "/api/trx/audit-log",
      actionName: "listTrxAuditLogAction",
      title: "Inspeccionar bitácora inmutable",
      summary:
        "Lista eventos de `trx_audit_log` con snapshots `beforeData`/`afterData`, actor y motivo.",
      tier: "Pro",
      permissions: ["trx:audit.read"],
      validationRules: [
        "Filtros opcionales: `entityType`, `action`, `limit`.",
      ],
      defaultPayload: {
        entityType: "",
        action: "",
        limit: 25,
      },
      execute: async (payload) =>
        listTrxAuditLogAction({
          entityType: asOptionalString(payload.entityType) as
            | TrxAuditEntityType
            | undefined,
          action: asOptionalString(payload.action) as
            | TrxAuditAction
            | undefined,
          limit: asOptionalNumber(payload.limit) ?? 25,
        }),
    },
    {
      id: "trx-core.export-ledger",
      groupId: "reports",
      method: "GET",
      path: "/api/trx/reports/export",
      actionName: "getTrxSummaryReportAction",
      title: "Exportar libro consolidado",
      summary:
        "Genera el reporte consolidado por rango de fechas, cuentas y saldos por cobrar en formato estructurado.",
      tier: "Pro",
      permissions: ["trx:reports.export"],
      validationRules: [
        "`dateFrom` y `dateTo` en formato `YYYY-MM-DD`.",
        "`accountId` opcional.",
      ],
      defaultPayload: {
        dateFrom: monthStart,
        dateTo: today,
        accountId: "",
      },
      execute: async (payload) =>
        getTrxSummaryReportAction(
          asOptionalString(payload.dateFrom) ?? monthStart,
          asOptionalString(payload.dateTo) ?? today,
          asOptionalString(payload.accountId)
        ),
    },
  ];
}

export function TrxLabView({
  sqlFiles = DEFAULT_SQL_FALLBACK,
  controlledTab,
  onTabChange,
  onNotify,
  onCopy,
}: TrxLabViewProps) {
  const [internalTab, setInternalTab] = useState<TrxLabTabId>("sandbox");
  const activeTab = controlledTab ?? internalTab;

  const setActiveTab = (tab: TrxLabTabId) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const endpoints = useMemo(() => buildEndpointSpecs(), []);

  // Estado UI del explorador Swagger
  const [searchQuery, setSearchQuery] = useState("");
  const [tierFilter, setTierFilter] = useState<"Todos" | TierLabel>("Todos");
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(
    {}
  );
  const [expandedId, setExpandedId] = useState<string>("trx-core.orders-create");
  const [payloadDrafts, setPayloadDrafts] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const ep of endpoints) {
      initial[ep.id] = JSON.stringify(ep.defaultPayload, null, 2);
    }
    return initial;
  });
  const [runningId, setRunningId] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, ExecutionResultState>>(
    {}
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resettingMock, setResettingMock] = useState(false);

  // Estado de configuración (sincronizado entre Pestaña 1 PATCH /config y Pestaña 2 switches)
  const [config, setConfig] = useState<TrxConfigRecord>({
    orgId: "mock",
    ...DEFAULT_TRX_CONFIG,
    createdAt: "",
    updatedAt: "",
  });
  const [taxRateDraft, setTaxRateDraft] = useState("13");
  const [savingConfig, setSavingConfig] = useState(false);

  // Pestaña 3: SQL viewer
  const [activeSqlFile, setActiveSqlFile] = useState<SqlFileKey>("schema");
  const [copiedSqlKey, setCopiedSqlKey] = useState<SqlFileKey | null>(null);

  const loadConfig = useCallback(async () => {
    const res = await getTrxConfigAction();
    if (res.ok) {
      setConfig(res.data);
      setTaxRateDraft(
        res.data.defaultTaxRate > 0 ? String(res.data.defaultTaxRate) : "13"
      );
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const notify = useCallback(
    (msg: string) => {
      onNotify?.(msg);
    },
    [onNotify]
  );

  const copyText = useCallback(
    (text: string, successMsg: string, indicatorKey: string, isSql = false) => {
      if (onCopy) {
        onCopy(text, successMsg);
      } else if (typeof navigator !== "undefined" && navigator.clipboard) {
        void navigator.clipboard.writeText(text);
        notify(successMsg);
      }
      if (isSql) {
        setCopiedSqlKey(indicatorKey as SqlFileKey);
        window.setTimeout(() => setCopiedSqlKey(null), 1800);
      } else {
        setCopiedId(indicatorKey);
        window.setTimeout(() => setCopiedId(null), 1800);
      }
    },
    [onCopy, notify]
  );

  const filteredEndpoints = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return endpoints.filter((ep) => {
      const matchTier = tierFilter === "Todos" || ep.tier === tierFilter;
      const matchQuery =
        q.length === 0 ||
        ep.path.toLowerCase().includes(q) ||
        ep.title.toLowerCase().includes(q) ||
        ep.actionName.toLowerCase().includes(q) ||
        ep.method.toLowerCase().includes(q);
      return matchTier && matchQuery;
    });
  }, [endpoints, searchQuery, tierFilter]);

  const handleResetJson = (ep: EndpointSpec, presetPayload?: Record<string, unknown>) => {
    const source = presetPayload ?? ep.defaultPayload;
    setPayloadDrafts((prev) => ({
      ...prev,
      [ep.id]: JSON.stringify(source, null, 2),
    }));
  };

  const handleExecute = async (ep: EndpointSpec) => {
    const rawDraft = payloadDrafts[ep.id] ?? "{}";
    let parsedPayload: Record<string, unknown>;

    const start = performance.now();
    try {
      const candidate: unknown = rawDraft.trim() ? JSON.parse(rawDraft) : {};
      if (
        candidate === null ||
        typeof candidate !== "object" ||
        Array.isArray(candidate)
      ) {
        setResults((prev) => ({
          ...prev,
          [ep.id]: {
            statusCode: 400,
            statusText: "Bad Request",
            ok: false,
            latencyMs: Math.round(performance.now() - start),
            body: JSON.stringify(
              {
                ok: false,
                code: "INVALID_JSON_OBJECT",
                message: "El cuerpo JSON debe ser un objeto válido ({ ... }).",
              },
              null,
              2
            ),
          },
        }));
        return;
      }
      parsedPayload = candidate as Record<string, unknown>;
    } catch (err) {
      setResults((prev) => ({
        ...prev,
        [ep.id]: {
          statusCode: 400,
          statusText: "Bad Request",
          ok: false,
          latencyMs: Math.round(performance.now() - start),
          body: JSON.stringify(
            {
              ok: false,
              code: "JSON_PARSE_ERROR",
              message:
                err instanceof Error ? err.message : "Error de sintaxis JSON.",
            },
            null,
            2
          ),
        },
      }));
      return;
    }

    setRunningId(ep.id);
    try {
      const res = await ep.execute(parsedPayload);
      const latencyMs = Math.max(1, Math.round(performance.now() - start));

      if (!res.ok) {
        const http = mapErrorToHttpStatus(res.code);
        setResults((prev) => ({
          ...prev,
          [ep.id]: {
            statusCode: http.status,
            statusText: http.text,
            ok: false,
            latencyMs,
            body: JSON.stringify(res, null, 2),
          },
        }));
        return;
      }

      const dataObj =
        res.data && typeof res.data === "object"
          ? (res.data as Record<string, unknown>)
          : null;
      const isReplay = dataObj?.replayedFromIdempotency === true;

      if (ep.id === "trx-core.config-manage") {
        await loadConfig();
      }

      setResults((prev) => ({
        ...prev,
        [ep.id]: {
          statusCode: 200,
          statusText: "OK",
          ok: true,
          latencyMs,
          body: JSON.stringify(res, null, 2),
          note: isReplay
            ? "Replay idempotente (registro previo devuelto sin duplicar)"
            : undefined,
        },
      }));
    } finally {
      setRunningId(null);
    }
  };

  const handleResetMock = async () => {
    setResettingMock(true);
    try {
      await resetTrxMockStateAction();
      setResults({});
      await loadConfig();
      notify("Estado mock reiniciado a los datos semilla iniciales.");
    } finally {
      setResettingMock(false);
    }
  };

  const handleToggleConfig = async (
    key: (typeof CONFIG_SWITCHES)[number]["key"]
  ) => {
    const nextValue = !config[key];
    setSavingConfig(true);
    try {
      const patch: Partial<TrxConfig> = { [key]: nextValue };
      if (key === "enableTax" && nextValue && config.defaultTaxRate === 0) {
        patch.defaultTaxRate = Number(taxRateDraft) || 13;
      }
      const res = await upsertTrxConfigAction(patch);
      if (res.ok) {
        setConfig(res.data);
        setPayloadDrafts((prev) => ({
          ...prev,
          "trx-core.config-manage": JSON.stringify(
            {
              allowPartialPayments: res.data.allowPartialPayments,
              requireOpenSession: res.data.requireOpenSession,
              allowVoidAfterClose: res.data.allowVoidAfterClose,
              enableSellerTracking: res.data.enableSellerTracking,
              enableTax: res.data.enableTax,
              defaultTaxRate: res.data.defaultTaxRate,
              orderCodePrefix: res.data.orderCodePrefix,
            },
            null,
            2
          ),
        }));
        notify(
          `TRX_CONFIG actualizado: ${key} = ${nextValue ? "true" : "false"}`
        );
      } else {
        notify(res.message);
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const handleApplyTaxRate = async () => {
    setSavingConfig(true);
    try {
      const res = await upsertTrxConfigAction({
        defaultTaxRate: Number(taxRateDraft),
      });
      if (res.ok) {
        setConfig(res.data);
        notify(`defaultTaxRate actualizado a ${res.data.defaultTaxRate}%`);
      } else {
        notify(res.message);
      }
    } finally {
      setSavingConfig(false);
    }
  };

  const manifestByTier = useMemo(
    () => ({
      ESENCIAL: TRX_CORE_MANIFEST.endpoints.filter(
        (ep) => ep.minTier === "ESENCIAL"
      ),
      CONTROL: TRX_CORE_MANIFEST.endpoints.filter(
        (ep) => ep.minTier === "CONTROL"
      ),
      PRO: TRX_CORE_MANIFEST.endpoints.filter((ep) => ep.minTier === "PRO"),
    }),
    []
  );

  const currentSqlMeta = useMemo(() => {
    const map: Record<
      SqlFileKey,
      { fileName: string; path: string; badge: string; summary: string }
    > = {
      schema: {
        fileName: "001_schema.sql",
        path: "src/modules/trx-core/sql/001_schema.sql",
        badge: "10 tablas · NUMERIC(14,2)",
        summary:
          "Esquema relacional completo con índice único parcial anti-doble sesión OPEN, claves de idempotencia y bitácora inmutable.",
      },
      rpc: {
        fileName: "002_rpc.sql",
        path: "src/modules/trx-core/sql/002_rpc.sql",
        badge: "5 RPCs atómicas · FOR UPDATE",
        summary:
          "Funciones PL/pgSQL atómicas para numeración secuencial, orden con pago mixto, cobro/reembolso, soft-void y transferencias sin deadlocks.",
      },
      rls: {
        fileName: "003_rls.sql",
        path: "src/modules/trx-core/sql/003_rls.sql",
        badge: "Row Level Security · Multi-org",
        summary:
          "Políticas aisladas por org_id sobre las 10 tablas trx_*, bitácora solo lectura/inserción y ganchos para auth-rbac.",
      },
    };
    return map[activeSqlFile];
  }, [activeSqlFile]);

  const currentSqlContent = sqlFiles[activeSqlFile];
  const currentSqlLines = currentSqlContent.split("\n").length;

  return (
    <div className="space-y-5">
      {/* Pestañas locales solo si se monta fuera de LabWorkspace */}
      {!controlledTab && (
        <div
          className="flex flex-nowrap overflow-x-auto items-center gap-6 border-b border-[#13191B]/15 pb-1 custom-scroll"
          role="tablist"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "sandbox"}
            onClick={() => setActiveTab("sandbox")}
            className={`lab-tab-btn whitespace-nowrap shrink-0 ${
              activeTab === "sandbox" ? "is-active" : ""
            }`}
          >
            Explorador de Endpoints
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "commercial"}
            onClick={() => setActiveTab("commercial")}
            className={`lab-tab-btn whitespace-nowrap shrink-0 ${
              activeTab === "commercial" ? "is-active" : ""
            }`}
          >
            Matriz Comercial y Switches
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "sql"}
            onClick={() => setActiveTab("sql")}
            className={`lab-tab-btn whitespace-nowrap shrink-0 ${
              activeTab === "sql" ? "is-active" : ""
            }`}
          >
            SQL y Políticas RLS
          </button>
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 1: EXPLORADOR DE ENDPOINTS (ESTILO SWAGGER / OPENAPI)
      ===================================================================== */}
      {activeTab === "sandbox" && (
        <div className="space-y-4">
          {/* Barra superior de especificación estilo OpenAPI (sobria, sin KPIs de caja) */}
          <ArchitectPanel rail="left" className="p-4 sm:p-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-[#13191B]">
                    {TRX_CORE_MANIFEST.slug}
                  </span>
                  <span className="text-[11px] font-mono font-semibold px-2 py-0.5 rounded bg-[#1B4D6E]/10 text-[#1B4D6E] tabular-nums">
                    v{TRX_CORE_MANIFEST.version}
                  </span>
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#1E6F5C]/10 text-[#1E6F5C]">
                    OAS 3.1 · Adapter: mock
                  </span>
                  <span className="text-[11px] font-mono text-[#788288] tabular-nums">
                    {endpoints.length} endpoints
                  </span>
                </div>
                <p className="text-xs text-[#4B555B]">
                  Especificación interactiva de las 16 operaciones lógicas de{" "}
                  <span className="font-medium text-[#13191B]">trx-core</span>.
                  Cada ejecución invoca la Server Action real en{" "}
                  <code className="font-mono text-[#13191B]">actions.ts</code>{" "}
                  con validadores y recálculo en servidor.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#788288] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Filtrar ruta o acción..."
                    className="pl-8 pr-3 py-1.5 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B] focus:outline-none focus:border-[#832158] w-48 sm:w-56 font-mono"
                  />
                </div>

                <div className="inline-flex items-center p-0.5 rounded-lg bg-[#E6E8E9] border border-[#13191B]/12">
                  {(["Todos", "Esencial", "Control", "Pro"] as const).map(
                    (tier) => (
                      <button
                        key={tier}
                        type="button"
                        onClick={() => setTierFilter(tier)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                          tierFilter === tier
                            ? "bg-white text-[#13191B] shadow-xs"
                            : "text-[#4B555B] hover:text-[#13191B]"
                        }`}
                      >
                        {tier}
                      </button>
                    )
                  )}
                </div>

                <button
                  type="button"
                  disabled={resettingMock}
                  onClick={handleResetMock}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#4B555B] bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg hover:border-[#832158] hover:text-[#832158] transition-colors disabled:opacity-50"
                >
                  <RotateCcw
                    className={`w-3.5 h-3.5 ${resettingMock ? "animate-spin" : ""}`}
                  />
                  Reset Mock
                </button>
              </div>
            </div>
          </ArchitectPanel>

          {/* Bloques colapsables estilo Swagger por dominio */}
          <div className="space-y-4">
            {ENDPOINT_GROUPS.map((group) => {
              const groupEndpoints = filteredEndpoints.filter(
                (ep) => ep.groupId === group.id
              );
              if (groupEndpoints.length === 0) return null;
              const isCollapsed = Boolean(collapsedGroups[group.id]);

              return (
                <ArchitectPanel
                  key={group.id}
                  className="overflow-hidden border-[#13191B]/15"
                >
                  {/* Encabezado de grupo */}
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [group.id]: !prev[group.id],
                      }))
                    }
                    className="w-full px-5 py-3.5 bg-[#F2F4F5] hover:bg-[#EBEEF0] transition-colors flex items-center justify-between gap-3 text-left border-b border-[#13191B]/10"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2.5">
                        <span className="text-sm sm:text-base font-display font-semibold text-[#13191B]">
                          {group.title}
                        </span>
                        <span className="text-[11px] font-mono font-semibold text-[#4B555B] bg-[#E6E8E9] px-2 py-0.5 rounded tabular-nums">
                          {groupEndpoints.length}
                        </span>
                      </div>
                      <p className="text-xs text-[#4B555B] mt-0.5 truncate">
                        {group.subtitle}
                      </p>
                    </div>
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-[#4B555B] shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#4B555B] shrink-0" />
                    )}
                  </button>

                  {/* Lista de filas acordeón de endpoints */}
                  {!isCollapsed && (
                    <div className="p-3 sm:p-4 space-y-2.5 bg-[#F8F9FA]/60">
                      {groupEndpoints.map((ep) => {
                        const isOpen = expandedId === ep.id;
                        const isRunning = runningId === ep.id;
                        const draft = payloadDrafts[ep.id] ?? "{}";
                        const result = results[ep.id];

                        return (
                          <div
                            key={ep.id}
                            className={`rounded-xl border transition-all overflow-hidden ${getGroupBorderAccent(
                              ep.method
                            )}`}
                          >
                            {/* Fila resumen Swagger */}
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedId(isOpen ? "" : ep.id)
                              }
                              className="w-full px-3.5 py-2.5 flex flex-wrap md:flex-nowrap items-center gap-3 text-left hover:bg-white/70 transition-colors"
                            >
                              <span
                                className={`inline-flex items-center justify-center w-16 py-1 rounded-md text-[11px] font-mono font-bold tracking-wide shrink-0 ${getMethodBadgeClasses(
                                  ep.method
                                )}`}
                              >
                                {ep.method}
                              </span>

                              <code className="text-xs sm:text-[13px] font-mono font-semibold text-[#13191B] shrink-0">
                                {ep.path}
                              </code>

                              <span className="text-xs text-[#4B555B] flex-1 min-w-[160px] truncate">
                                {ep.title}
                              </span>

                              <div className="flex items-center gap-2 ml-auto shrink-0">
                                {result && (
                                  <span
                                    className={`text-[11px] font-mono font-semibold tabular-nums px-2 py-0.5 rounded border ${
                                      result.ok
                                        ? "bg-[#1E6F5C]/10 text-[#1E6F5C] border-[#1E6F5C]/25"
                                        : "bg-[#832158]/10 text-[#832158] border-[#832158]/25"
                                    }`}
                                  >
                                    {result.statusCode} · {result.latencyMs}ms
                                  </span>
                                )}
                                <span
                                  className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${getTierBadgeClasses(
                                    ep.tier
                                  )}`}
                                >
                                  {ep.tier}
                                </span>
                                {isOpen ? (
                                  <ChevronDown className="w-4 h-4 text-[#4B555B]" />
                                ) : (
                                  <ChevronRight className="w-4 h-4 text-[#4B555B]" />
                                )}
                              </div>
                            </button>

                            {/* Cuerpo expandido: Request (Try it out) | Response */}
                            {isOpen && (
                              <div className="border-t border-[#13191B]/12 bg-white p-4 space-y-4">
                                {/* Metadata rápida del endpoint */}
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#13191B]/10">
                                  <p className="text-xs text-[#4B555B] max-w-3xl">
                                    {ep.summary}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono text-[#788288] shrink-0">
                                    <span className="px-2 py-0.5 rounded bg-[#F2F4F5] border border-[#13191B]/10 text-[#13191B]">
                                      {ep.actionName}
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-[#F2F4F5] border border-[#13191B]/10">
                                      {ep.permissions.join(", ")}
                                    </span>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
                                  {/* Columna 1: Request (Try it out) */}
                                  <div className="space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="text-xs font-semibold text-[#13191B]">
                                        Request · Try it out
                                      </span>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {ep.presets?.map((preset) => (
                                          <button
                                            key={preset.label}
                                            type="button"
                                            onClick={() =>
                                              handleResetJson(ep, preset.payload)
                                            }
                                            className="px-2 py-1 text-[10px] font-semibold rounded bg-[#1B4D6E]/8 text-[#1B4D6E] border border-[#1B4D6E]/20 hover:bg-[#1B4D6E]/15 transition-colors"
                                          >
                                            {preset.label}
                                          </button>
                                        ))}
                                        <button
                                          type="button"
                                          onClick={() => handleResetJson(ep)}
                                          className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold rounded bg-[#F2F4F5] text-[#4B555B] border border-[#13191B]/14 hover:text-[#13191B]"
                                        >
                                          <RotateCcw className="w-3 h-3" />
                                          Reset JSON
                                        </button>
                                      </div>
                                    </div>

                                    {/* Reglas de validación */}
                                    <ul className="space-y-1 text-[11px] text-[#4B555B] bg-[#F2F4F5] border border-[#13191B]/10 rounded-lg px-3 py-2">
                                      {ep.validationRules.map((rule) => (
                                        <li key={rule} className="leading-snug">
                                          • {rule}
                                        </li>
                                      ))}
                                    </ul>

                                    {/* Editor JSON monoespaciado */}
                                    <textarea
                                      rows={12}
                                      spellCheck={false}
                                      value={draft}
                                      onChange={(e) =>
                                        setPayloadDrafts((prev) => ({
                                          ...prev,
                                          [ep.id]: e.target.value,
                                        }))
                                      }
                                      className="w-full p-3 text-xs font-mono leading-relaxed bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/18 rounded-lg focus:outline-none focus:border-[#832158] custom-scroll tabular-nums"
                                    />

                                    <div className="flex items-center gap-2.5">
                                      <button
                                        type="button"
                                        disabled={isRunning}
                                        onClick={() => void handleExecute(ep)}
                                        className="inline-flex items-center gap-2 px-5 py-2 bg-[#1E6F5C] hover:opacity-95 text-white text-xs font-semibold btn-asymmetric transition-opacity disabled:opacity-50"
                                      >
                                        <Play className="w-3.5 h-3.5 fill-current" />
                                        {isRunning ? "Ejecutando..." : "Ejecutar"}
                                      </button>
                                      <span className="text-[11px] text-[#788288]">
                                        Llama a la Server Action real en modo{" "}
                                        <code className="font-mono">mock</code>
                                      </span>
                                    </div>
                                  </div>

                                  {/* Columna 2: Response */}
                                  <div className="space-y-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <span className="text-xs font-semibold text-[#13191B]">
                                          Response
                                        </span>
                                        {result ? (
                                          <>
                                            <span
                                              className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded border tabular-nums ${
                                                result.ok
                                                  ? "bg-[#1E6F5C]/12 text-[#1E6F5C] border-[#1E6F5C]/25"
                                                  : "bg-[#832158]/10 text-[#832158] border-[#832158]/25"
                                              }`}
                                            >
                                              {result.statusCode}{" "}
                                              {result.statusText}
                                            </span>
                                            <span className="text-[11px] font-mono text-[#788288] tabular-nums">
                                              {result.latencyMs} ms
                                            </span>
                                          </>
                                        ) : (
                                          <span className="text-[11px] font-mono text-[#788288]">
                                            Sin ejecutar
                                          </span>
                                        )}
                                      </div>

                                      {result && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            copyText(
                                              result.body,
                                              "Respuesta JSON copiada al portapapeles",
                                              ep.id
                                            )
                                          }
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold bg-[#F2F4F5] text-[#13191B] border border-[#13191B]/14 rounded-lg hover:border-[#832158] hover:text-[#832158] transition-colors"
                                        >
                                          {copiedId === ep.id ? (
                                            <>
                                              <Check className="w-3 h-3" />
                                              Copiado
                                            </>
                                          ) : (
                                            <>
                                              <Copy className="w-3 h-3" />
                                              Copiar JSON
                                            </>
                                          )}
                                        </button>
                                      )}
                                    </div>

                                    {result?.note && (
                                      <div className="px-3 py-1.5 rounded-lg bg-[#1B4D6E]/8 border border-[#1B4D6E]/20 text-[11px] font-medium text-[#1B4D6E]">
                                        {result.note}
                                      </div>
                                    )}

                                    <pre
                                      className={`p-3.5 rounded-lg border text-xs font-mono leading-relaxed overflow-auto max-h-[360px] min-h-[268px] custom-scroll tabular-nums ${
                                        result
                                          ? result.ok
                                            ? "bg-[#F2F4F5] border-[#1E6F5C]/25 text-[#13191B]"
                                            : "bg-[#832158]/[0.04] border-[#832158]/25 text-[#832158]"
                                          : "bg-[#F2F4F5] border-[#13191B]/12 text-[#788288]"
                                      }`}
                                    >
                                      <code>
                                        {result
                                          ? result.body
                                          : `// Presiona "Ejecutar" para invocar\n// ${ep.method} ${ep.path}\n// y visualizar el JSON real devuelto por ${ep.actionName}.`}
                                      </code>
                                    </pre>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </ArchitectPanel>
              );
            })}

            {filteredEndpoints.length === 0 && (
              <ArchitectPanel className="p-8 text-center text-xs text-[#788288]">
                No hay endpoints que coincidan con el filtro actual.
              </ArchitectPanel>
            )}
          </div>
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 2: MATRIZ COMERCIAL Y SWITCHES (TRX_CONFIG)
      ===================================================================== */}
      {activeTab === "commercial" && (
        <div className="space-y-5">
          <ArchitectPanel rail="left" className="p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#832158]/10 text-[#832158] flex items-center justify-center shrink-0">
                  <SlidersHorizontal className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-lg font-display font-semibold text-[#13191B]">
                    Interruptores operativos (TRX_CONFIG)
                  </h2>
                  <p className="text-xs text-[#4B555B] mt-0.5">
                    Cambia cualquier regla aquí y vuelve al explorador Swagger:
                    los endpoints validan contra esta configuración en vivo.
                  </p>
                </div>
              </div>
              <span className="text-xs font-mono text-[#4B555B] tabular-nums">
                prefix: <strong>{config.orderCodePrefix}</strong> · currency:{" "}
                <strong>{config.defaultCurrency}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {CONFIG_SWITCHES.map((sw) => {
                const isOn = config[sw.key];
                return (
                  <div
                    key={sw.key}
                    className="p-4 rounded-xl bg-[#F2F4F5] border border-[#13191B]/12 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#13191B]">
                          {sw.label}
                        </span>
                        <code className="text-[11px] font-mono text-[#1B4D6E]">
                          {sw.key}
                        </code>
                      </div>
                      <p className="text-xs text-[#4B555B] leading-relaxed">
                        {sw.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isOn}
                      disabled={savingConfig}
                      onClick={() => void handleToggleConfig(sw.key)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        isOn ? "bg-[#1E6F5C]" : "bg-[#13191B]/20"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          isOn ? "translate-x-6" : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                );
              })}

              <div className="p-4 rounded-xl bg-[#F2F4F5] border border-[#13191B]/12 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-[#13191B]">
                    Tasa de impuesto por defecto (%)
                  </span>
                  <p className="text-xs text-[#4B555B]">
                    Aplicada por <code className="font-mono">calculateOrderTotals</code>{" "}
                    cuando <code className="font-mono">enableTax</code> es{" "}
                    <code className="font-mono">true</code>.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    value={taxRateDraft}
                    onChange={(e) => setTaxRateDraft(e.target.value)}
                    className="w-20 px-2.5 py-1.5 text-sm font-mono tabular-nums bg-white border border-[#13191B]/18 rounded-lg focus:outline-none focus:border-[#832158]"
                  />
                  <button
                    type="button"
                    disabled={savingConfig}
                    onClick={() => void handleApplyTaxRate()}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#13191B] text-white rounded-lg hover:bg-[#832158] transition-colors disabled:opacity-50"
                  >
                    Aplicar
                  </button>
                </div>
              </div>
            </div>
          </ArchitectPanel>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {(
              [
                {
                  tierKey: "ESENCIAL" as const,
                  title: "Esencial",
                  accent: "#1E6F5C",
                  subtitle: "Operación base: órdenes, pagos, cuentas y categorías",
                },
                {
                  tierKey: "CONTROL" as const,
                  title: "Control",
                  accent: "#1B4D6E",
                  subtitle: "Turnos, arqueos, transferencias, cobranzas y soft-void",
                },
                {
                  tierKey: "PRO" as const,
                  title: "Pro",
                  accent: "#832158",
                  subtitle: "Reembolsos, TRX_CONFIG, bitácora inmutable y exportación",
                },
              ] as const
            ).map((plan) => {
              const tierEndpoints = manifestByTier[plan.tierKey];
              return (
                <ArchitectPanel key={plan.tierKey} className="p-5 space-y-4">
                  <div className="pb-3 border-b border-[#13191B]/12 flex items-start justify-between gap-2">
                    <div>
                      <span
                        className="inline-block text-xs font-semibold px-2.5 py-0.5 rounded-md mb-1.5"
                        style={{
                          backgroundColor: `${plan.accent}18`,
                          color: plan.accent,
                        }}
                      >
                        Nivel {plan.title}
                      </span>
                      <p className="text-xs text-[#4B555B]">{plan.subtitle}</p>
                    </div>
                    <span className="text-lg font-display font-semibold tabular-nums text-[#13191B]">
                      {tierEndpoints.length}
                    </span>
                  </div>

                  <div className="space-y-2.5">
                    {tierEndpoints.map((ep) => (
                      <div
                        key={ep.id}
                        className="p-3 rounded-xl bg-[#F2F4F5] border border-[#13191B]/10 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#13191B]">
                            {ep.name}
                          </span>
                          <span className="text-[10px] font-medium text-[#788288] shrink-0">
                            {ep.domainGroup}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#4B555B] leading-relaxed">
                          {ep.description}
                        </p>
                        <div className="pt-0.5 text-[10px] text-[#788288] font-mono truncate">
                          {ep.handler}
                        </div>
                      </div>
                    ))}
                  </div>
                </ArchitectPanel>
              );
            })}
          </div>
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 3: SQL Y POLÍTICAS RLS
      ===================================================================== */}
      {activeTab === "sql" && (
        <ArchitectPanel rail="left" className="p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#13191B]/12">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#1E6F5C]/10 text-[#1E6F5C] flex items-center justify-center shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-lg font-display font-semibold text-[#13191B]">
                  SQL y Políticas RLS
                </h2>
                <p className="text-xs text-[#4B555B] mt-0.5">
                  Scripts idempotentes listos para PostgreSQL / Supabase (100%{" "}
                  <code className="font-mono">NUMERIC(14,2)</code>, cero{" "}
                  <code className="font-mono">FLOAT</code>).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { key: "schema", label: "001_schema.sql", icon: Database },
                  { key: "rpc", label: "002_rpc.sql", icon: FileCode2 },
                  { key: "rls", label: "003_rls.sql", icon: ShieldCheck },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeSqlFile === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setActiveSqlFile(tab.key)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-mono font-semibold border transition-colors ${
                      active
                        ? "bg-[#832158] text-white border-[#832158]"
                        : "bg-[#F2F4F5] text-[#4B555B] border-[#13191B]/16 hover:border-[#13191B]/40 hover:text-[#13191B]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F2F4F5] border border-[#13191B]/12">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <code className="text-xs font-mono font-semibold text-[#13191B]">
                  {currentSqlMeta.path}
                </code>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#1E6F5C]/10 text-[#1E6F5C]">
                  {currentSqlMeta.badge}
                </span>
                <span className="text-[11px] font-mono text-[#788288] tabular-nums">
                  {currentSqlLines} líneas
                </span>
              </div>
              <p className="text-xs text-[#4B555B]">{currentSqlMeta.summary}</p>
            </div>

            <button
              type="button"
              onClick={() =>
                copyText(
                  currentSqlContent,
                  `${currentSqlMeta.fileName} copiado al portapapeles`,
                  activeSqlFile,
                  true
                )
              }
              className="inline-flex items-center gap-1.5 self-start sm:self-auto px-4 py-2 bg-[#13191B] text-white text-xs font-semibold btn-asymmetric hover:bg-[#832158] transition-colors shrink-0"
            >
              {copiedSqlKey === activeSqlFile ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Copiado
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  Copiar SQL
                </>
              )}
            </button>
          </div>

          <pre className="p-4 sm:p-5 rounded-xl bg-[#F2F4F5] border border-[#13191B]/14 text-xs text-[#13191B] leading-relaxed overflow-auto max-h-[540px] custom-scroll font-mono">
            <code>{currentSqlContent}</code>
          </pre>
        </ArchitectPanel>
      )}
    </div>
  );
}
