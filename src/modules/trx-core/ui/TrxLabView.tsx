"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Ban,
  Check,
  Clock,
  Copy,
  Database,
  FileCode2,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlock,
  Wallet,
  X,
} from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import {
  closeTrxSessionAction,
  createTrxOrderWithPaymentsAction,
  getTrxConfigAction,
  getTrxDailyReportAction,
  getTrxSessionSummaryAction,
  listTrxAccountsAction,
  listTrxCategoriesAction,
  listTrxOrdersAction,
  listTrxPaymentsAction,
  listTrxReceivablesAction,
  listTrxSessionsAction,
  listTrxTransfersAction,
  openTrxSessionAction,
  registerTrxPaymentAction,
  resetTrxMockStateAction,
  transferTrxBetweenAccountsAction,
  upsertTrxConfigAction,
  voidTrxPaymentAction,
} from "../actions";
import type { DailyReportResult } from "../adapters/repository";
import {
  calculateCashArqueo,
  calculateOrderTotals,
  DEFAULT_TRX_CONFIG,
  roundMoney,
  TRX_CORE_MANIFEST,
  type CashSessionSummary,
  type OrderPaymentStatus,
  type PaymentDirection,
  type PaymentMethod,
  type PaymentStatus,
  type TrxAccount,
  type TrxCashSession,
  type TrxCategory,
  type TrxConfig,
  type TrxConfigRecord,
  type TrxOrder,
  type TrxPayment,
  type TrxTransfer,
} from "../client";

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

type QuickActionMode = "order" | "payment" | "transfer" | "void" | "session";
type SqlFileKey = "schema" | "rpc" | "rls";

interface OrderDraftItem {
  id: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
}

const DEFAULT_SQL_FALLBACK: TrxSqlBundle = {
  schema:
    "-- Ejecuta src/modules/trx-core/sql/001_schema.sql para crear las 10 tablas trx_* con NUMERIC(14,2).",
  rpc: "-- Ejecuta src/modules/trx-core/sql/002_rpc.sql para instalar las 5 funciones atómicas PL/pgSQL.",
  rls: "-- Ejecuta src/modules/trx-core/sql/003_rls.sql para activar Row Level Security en las 10 tablas trx_*.",
};

const PAYMENT_METHODS: readonly { value: PaymentMethod; label: string }[] = [
  { value: "CASH", label: "Efectivo" },
  { value: "QR", label: "QR" },
  { value: "TRANSFER", label: "Transferencia" },
  { value: "CARD", label: "Tarjeta" },
];

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: "Efectivo",
  QR: "QR",
  TRANSFER: "Transferencia",
  CARD: "Tarjeta",
};

const ACCOUNT_TYPE_LABELS: Record<TrxAccount["type"], string> = {
  CASH: "Caja física",
  BANK: "Cuenta bancaria",
  QR: "Cuenta QR",
  WALLET: "Billetera",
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
      "Habilita ventas a crédito o anticipos con seguimiento automático de saldo pendiente (PARTIAL / PENDING).",
  },
  {
    key: "requireOpenSession",
    label: "Exigir turno de caja abierto",
    description:
      "Bloquea cobros u órdenes si no existe una sesión OPEN vinculada a la cuenta seleccionada.",
  },
  {
    key: "allowVoidAfterClose",
    label: "Permitir anulación tras cierre de caja",
    description:
      "Si está desactivado, los pagos de sesiones cerradas no se anulan: el sistema exige emitir un reembolso (REFUND).",
  },
  {
    key: "enableSellerTracking",
    label: "Seguimiento de vendedor responsable",
    description:
      "Asocia sellerId en cada orden para comisiones, metas por operador y auditoría comercial.",
  },
  {
    key: "enableTax",
    label: "Cálculo automático de impuestos",
    description:
      "Aplica la tasa impositiva por defecto sobre la base neta al calcular los totales de nuevas órdenes.",
  },
];

function formatMoney(amount: number, currency = "BOB"): string {
  const symbol = currency === "BOB" ? "Bs." : currency;
  const formatted = new Intl.NumberFormat("es-BO", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(roundMoney(amount));
  return `${symbol} ${formatted}`;
}

function formatTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-BO", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function makeIdemKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getOrderBadgeClasses(status: OrderPaymentStatus): string {
  switch (status) {
    case "PAID":
      return "bg-[#0D5C54]/12 text-[#0D5C54] border-[#0D5C54]/25";
    case "PARTIAL":
      return "bg-[#166088]/12 text-[#166088] border-[#166088]/25";
    case "PENDING":
      return "bg-[#832158]/10 text-[#832158] border-[#832158]/25";
    case "VOIDED":
      return "bg-[#13191B]/8 text-[#788288] border-[#13191B]/15 line-through";
  }
}

function getPaymentBadgeClasses(status: PaymentStatus): string {
  return status === "POSTED"
    ? "bg-[#0D5C54]/12 text-[#0D5C54] border-[#0D5C54]/25"
    : "bg-[#832158]/10 text-[#832158] border-[#832158]/25";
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

  // Estado hidratado desde actions.ts (mock en memoria)
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);

  const [config, setConfig] = useState<TrxConfigRecord>({
    orgId: "mock",
    ...DEFAULT_TRX_CONFIG,
    createdAt: "",
    updatedAt: "",
  });
  const [accounts, setAccounts] = useState<readonly TrxAccount[]>([]);
  const [categories, setCategories] = useState<readonly TrxCategory[]>([]);
  const [sessions, setSessions] = useState<readonly TrxCashSession[]>([]);
  const [openSessionSummary, setOpenSessionSummary] =
    useState<CashSessionSummary | null>(null);
  const [orders, setOrders] = useState<readonly TrxOrder[]>([]);
  const [payments, setPayments] = useState<readonly TrxPayment[]>([]);
  const [transfers, setTransfers] = useState<readonly TrxTransfer[]>([]);
  const [receivables, setReceivables] = useState<readonly TrxOrder[]>([]);
  const [dailyReport, setDailyReport] = useState<DailyReportResult | null>(
    null
  );

  // Panel de acciones rápidas
  const [actionMode, setActionMode] = useState<QuickActionMode>("order");

  // Formulario: Nueva orden con pago mixto
  const [orderCustomer, setOrderCustomer] = useState("Comercial La Cumbre");
  const [orderCategoryId, setOrderCategoryId] = useState("");
  const [orderNotes, setOrderNotes] = useState("");
  const [orderItems, setOrderItems] = useState<OrderDraftItem[]>([
    {
      id: "item-1",
      description: "Servicio técnico integral",
      quantity: "1",
      unitPrice: "450",
      discountAmount: "0",
    },
    {
      id: "item-2",
      description: "Kit de repuestos certificados",
      quantity: "2",
      unitPrice: "125",
      discountAmount: "20",
    },
  ]);
  const [cashAccountId, setCashAccountId] = useState("");
  const [cashAmount, setCashAmount] = useState("400");
  const [qrAccountId, setQrAccountId] = useState("");
  const [qrAmount, setQrAmount] = useState("280");

  // Formulario: Registrar pago / abono / gasto
  const [payDirection, setPayDirection] = useState<PaymentDirection>("IN");
  const [payOrderId, setPayOrderId] = useState("");
  const [payAccountId, setPayAccountId] = useState("");
  const [payCategoryId, setPayCategoryId] = useState("");
  const [payMethod, setPayMethod] = useState<PaymentMethod>("CASH");
  const [payAmount, setPayAmount] = useState("200");
  const [payReference, setPayReference] = useState("");
  const [payNotes, setPayNotes] = useState("");

  // Formulario: Transferencia entre cajas
  const [transferFromId, setTransferFromId] = useState("");
  const [transferToId, setTransferToId] = useState("");
  const [transferAmount, setTransferAmount] = useState("100");
  const [transferNotes, setTransferNotes] = useState(
    "Traslado interno de efectivo"
  );

  // Formulario: Soft-void
  const [voidPaymentId, setVoidPaymentId] = useState("");
  const [voidReason, setVoidReason] = useState("");

  // Formulario: Sesión de caja (apertura / cierre + arqueo)
  const [sessionAccountId, setSessionAccountId] = useState("");
  const [openingAmountInput, setOpeningAmountInput] = useState("500");
  const [actualBalanceInput, setActualBalanceInput] = useState("");
  const [sessionNotes, setSessionNotes] = useState("");
  const [lastArqueoMessage, setLastArqueoMessage] = useState<string | null>(
    null
  );

  // Pestaña 2: tasa de impuesto editable
  const [taxRateDraft, setTaxRateDraft] = useState("13");

  // Pestaña 3: SQL viewer
  const [activeSqlFile, setActiveSqlFile] = useState<SqlFileKey>("schema");
  const [copiedSqlKey, setCopiedSqlKey] = useState<SqlFileKey | null>(null);

  const notify = useCallback(
    (text: string, type: "ok" | "error" = "ok") => {
      setFeedback({ type, text });
      onNotify?.(text);
    },
    [onNotify]
  );

  const loadSnapshot = useCallback(async () => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const [
      cfgRes,
      accRes,
      catRes,
      sessRes,
      ordRes,
      payRes,
      trfRes,
      recRes,
      dayRes,
    ] = await Promise.all([
      getTrxConfigAction(),
      listTrxAccountsAction(),
      listTrxCategoriesAction(),
      listTrxSessionsAction({ limit: 20 }),
      listTrxOrdersAction({ limit: 30 }),
      listTrxPaymentsAction({ limit: 30 }),
      listTrxTransfersAction(),
      listTrxReceivablesAction(),
      getTrxDailyReportAction(todayIso),
    ]);

    if (cfgRes.ok) {
      setConfig(cfgRes.data);
      setTaxRateDraft(
        cfgRes.data.defaultTaxRate > 0 ? String(cfgRes.data.defaultTaxRate) : "13"
      );
    }
    if (accRes.ok) {
      setAccounts(accRes.data);
      const cashAcc = accRes.data.find((a) => a.type === "CASH") ?? accRes.data[0];
      const qrAcc =
        accRes.data.find((a) => a.type === "QR") ??
        accRes.data[1] ??
        accRes.data[0];
      const thirdAcc = accRes.data[2] ?? qrAcc ?? cashAcc;

      setCashAccountId((prev) => prev || cashAcc?.id || "");
      setQrAccountId((prev) => prev || qrAcc?.id || "");
      setPayAccountId((prev) => prev || cashAcc?.id || "");
      setTransferFromId((prev) => prev || cashAcc?.id || "");
      setTransferToId((prev) => prev || thirdAcc?.id || "");
      setSessionAccountId((prev) => prev || cashAcc?.id || "");
    }
    if (catRes.ok) {
      setCategories(catRes.data);
      const firstIncome = catRes.data.find((c) => c.kind === "INCOME");
      setOrderCategoryId((prev) => prev || firstIncome?.id || "");
      setPayCategoryId((prev) => prev || firstIncome?.id || "");
    }
    if (sessRes.ok) {
      setSessions(sessRes.data);
      const activeOpen = sessRes.data.find((s) => s.status === "OPEN");
      if (activeOpen) {
        const sumRes = await getTrxSessionSummaryAction(activeOpen.id);
        if (sumRes.ok) {
          setOpenSessionSummary(sumRes.data);
          setActualBalanceInput((prev) =>
            prev.length > 0 ? prev : String(sumRes.data.expectedAmount)
          );
        }
      } else {
        setOpenSessionSummary(null);
      }
    }
    if (ordRes.ok) setOrders(ordRes.data.items);
    if (payRes.ok) {
      setPayments(payRes.data.items);
      const firstPosted = payRes.data.items.find((p) => p.status === "POSTED");
      setVoidPaymentId((prev) =>
        prev &&
        payRes.data.items.some((p) => p.id === prev && p.status === "POSTED")
          ? prev
          : firstPosted?.id ?? ""
      );
    }
    if (trfRes.ok) setTransfers(trfRes.data);
    if (recRes.ok) setReceivables(recRes.data);
    if (dayRes.ok) setDailyReport(dayRes.data);
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadSnapshot();
    };
    void run();
    return () => {
      active = false;
    };
  }, [loadSnapshot]);

  const accountById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts]
  );

  const openSessionByAccount = useMemo(() => {
    const map = new Map<string, TrxCashSession>();
    for (const s of sessions) {
      if (s.status === "OPEN") {
        map.set(s.accountId, s);
      }
    }
    return map;
  }, [sessions]);

  const primaryOpenSession = useMemo(
    () => sessions.find((s) => s.status === "OPEN") ?? null,
    [sessions]
  );

  const selectedAccountOpenSession = useMemo(
    () => openSessionByAccount.get(sessionAccountId) ?? null,
    [openSessionByAccount, sessionAccountId]
  );

  // Cálculo en vivo para la orden usando domain/calculations.ts
  const parsedOrderItems = useMemo(
    () =>
      orderItems.map((item) => ({
        description: item.description.trim(),
        quantity: Number(item.quantity) || 0,
        unitPrice: Number(item.unitPrice) || 0,
        discountAmount: Number(item.discountAmount) || 0,
      })),
    [orderItems]
  );

  const liveOrderTotals = useMemo(
    () => calculateOrderTotals(parsedOrderItems, 0, config),
    [parsedOrderItems, config]
  );

  const liveInitialPaid = useMemo(() => {
    const c = Math.max(0, Number(cashAmount) || 0);
    const q = Math.max(0, Number(qrAmount) || 0);
    return roundMoney(c + q);
  }, [cashAmount, qrAmount]);

  const liveOrderBalanceDue = useMemo(
    () => Math.max(0, roundMoney(liveOrderTotals.totalAmount - liveInitialPaid)),
    [liveOrderTotals.totalAmount, liveInitialPaid]
  );

  // Cálculo en vivo del arqueo si hay sesión abierta
  const liveArqueo = useMemo(() => {
    if (!openSessionSummary) return null;
    const counted = Number(actualBalanceInput);
    if (!Number.isFinite(counted) || actualBalanceInput.trim() === "") {
      return null;
    }
    return calculateCashArqueo(openSessionSummary.expectedAmount, counted);
  }, [openSessionSummary, actualBalanceInput]);

  const totalReceivableAmount = useMemo(
    () => receivables.reduce((acc, o) => roundMoney(acc + o.balanceDue), 0),
    [receivables]
  );

  const currency = config.defaultCurrency;

  // ---------------------------------------------------------------------------
  // Handlers de mutación contra actions.ts
  // ---------------------------------------------------------------------------
  const handleResetDemo = async () => {
    setBusy(true);
    try {
      await resetTrxMockStateAction();
      setActualBalanceInput("");
      setLastArqueoMessage(null);
      await loadSnapshot();
      notify("Estado de demostración reiniciado con los datos iniciales.");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateOrder = async () => {
    setBusy(true);
    try {
      const cashVal = roundMoney(Number(cashAmount) || 0);
      const qrVal = roundMoney(Number(qrAmount) || 0);
      const initialPayments = [];

      if (cashVal > 0 && cashAccountId) {
        initialPayments.push({
          accountId: cashAccountId,
          sessionId: openSessionByAccount.get(cashAccountId)?.id ?? null,
          method: "CASH" as const,
          amount: cashVal,
          notes: "Pago en efectivo (Sandbox /lab)",
        });
      }
      if (qrVal > 0 && qrAccountId) {
        initialPayments.push({
          accountId: qrAccountId,
          sessionId: openSessionByAccount.get(qrAccountId)?.id ?? null,
          method: "QR" as const,
          amount: qrVal,
          notes: "Pago por QR (Sandbox /lab)",
        });
      }

      const res = await createTrxOrderWithPaymentsAction({
        customerName: orderCustomer.trim() || "Cliente mostrador",
        categoryId: orderCategoryId || null,
        sessionId: primaryOpenSession?.id ?? null,
        notes: orderNotes.trim() || null,
        idempotencyKey: makeIdemKey("lab-order"),
        items: parsedOrderItems,
        initialPayments,
      });

      if (!res.ok) {
        notify(`${res.message} (${res.code})`, "error");
        return;
      }

      setOrderNotes("");
      await loadSnapshot();
      notify(
        `Orden ${res.data.order.code} creada (${res.data.order.paymentStatus}) por ${formatMoney(res.data.order.totalAmount, currency)}.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterPayment = async () => {
    setBusy(true);
    try {
      const amount = roundMoney(Number(payAmount) || 0);
      const res = await registerTrxPaymentAction({
        orderId: payDirection === "IN" && payOrderId ? payOrderId : null,
        accountId: payAccountId,
        sessionId: openSessionByAccount.get(payAccountId)?.id ?? null,
        categoryId: payCategoryId || null,
        direction: payDirection,
        method: payMethod,
        amount,
        referenceCode: payReference.trim() || null,
        notes:
          payNotes.trim() ||
          (payDirection === "IN"
            ? "Cobro registrado en Sandbox"
            : "Gasto registrado en Sandbox"),
        idempotencyKey: makeIdemKey("lab-pay"),
      });

      if (!res.ok) {
        notify(`${res.message} (${res.code})`, "error");
        return;
      }

      setPayReference("");
      setPayNotes("");
      setPayOrderId("");
      await loadSnapshot();
      notify(
        `${payDirection === "IN" ? "Ingreso" : "Egreso"} de ${formatMoney(res.data.payment.amount, currency)} registrado correctamente.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleTransfer = async () => {
    setBusy(true);
    try {
      const amount = roundMoney(Number(transferAmount) || 0);
      const res = await transferTrxBetweenAccountsAction({
        fromAccountId: transferFromId,
        toAccountId: transferToId,
        fromSessionId: openSessionByAccount.get(transferFromId)?.id ?? null,
        toSessionId: openSessionByAccount.get(transferToId)?.id ?? null,
        amount,
        notes: transferNotes.trim() || "Transferencia interna",
        idempotencyKey: makeIdemKey("lab-trf"),
      });

      if (!res.ok) {
        notify(`${res.message} (${res.code})`, "error");
        return;
      }

      await loadSnapshot();
      notify(
        `Transferencia interna de ${formatMoney(res.data.transfer.amount, currency)} aplicada sin alterar ingresos ni gastos.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleVoidPayment = async () => {
    if (!voidPaymentId) {
      notify("Selecciona un pago activo para anular.", "error");
      return;
    }
    setBusy(true);
    try {
      const res = await voidTrxPaymentAction(voidPaymentId, voidReason);
      if (!res.ok) {
        notify(`${res.message} (${res.code})`, "error");
        return;
      }

      setVoidReason("");
      await loadSnapshot();
      notify(
        `Pago de ${formatMoney(res.data.payment.amount, currency)} anulado (VOIDED) y saldos recalculados.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleOpenSession = async () => {
    setBusy(true);
    try {
      const openingAmount = roundMoney(Number(openingAmountInput) || 0);
      const res = await openTrxSessionAction({
        accountId: sessionAccountId,
        openingAmount,
        notes: sessionNotes.trim() || "Turno abierto desde Laboratorio",
      });

      if (!res.ok) {
        notify(`${res.message} (${res.code})`, "error");
        return;
      }

      setSessionNotes("");
      setActualBalanceInput("");
      setLastArqueoMessage(null);
      await loadSnapshot();
      notify(
        `Turno de caja abierto con fondo inicial de ${formatMoney(res.data.openingAmount, currency)}.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCloseSession = async () => {
    const targetSession = selectedAccountOpenSession ?? primaryOpenSession;
    if (!targetSession) {
      notify("No hay ninguna sesión de caja abierta para cerrar.", "error");
      return;
    }

    setBusy(true);
    try {
      const actualBalance = Number(actualBalanceInput);
      const res = await closeTrxSessionAction({
        sessionId: targetSession.id,
        actualBalance,
        notes: sessionNotes.trim() || "Cierre y arqueo desde Laboratorio",
      });

      if (!res.ok) {
        notify(`${res.message} (${res.code})`, "error");
        return;
      }

      const { arqueo } = res.data;
      const statusLabel =
        arqueo.status === "BALANCED"
          ? "Cuadrada"
          : arqueo.status === "OVERAGE"
            ? "Sobrante"
            : "Faltante";

      const msg = `Caja cerrada · ${statusLabel} (Esperado: ${formatMoney(arqueo.expectedBalance, currency)} · Contado: ${formatMoney(arqueo.actualBalance, currency)} · Diferencia: ${formatMoney(arqueo.difference, currency)}).`;
      setLastArqueoMessage(msg);
      setSessionNotes("");
      setActualBalanceInput("");
      await loadSnapshot();
      notify(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleConfig = async (
    key: (typeof CONFIG_SWITCHES)[number]["key"]
  ) => {
    const nextValue = !config[key];
    setBusy(true);
    try {
      const patch: Partial<TrxConfig> = { [key]: nextValue };
      if (key === "enableTax" && nextValue && config.defaultTaxRate === 0) {
        patch.defaultTaxRate = Number(taxRateDraft) || 13;
      }
      const res = await upsertTrxConfigAction(patch);
      if (!res.ok) {
        notify(res.message, "error");
        return;
      }
      setConfig(res.data);
      notify(`Configuración actualizada: ${key} = ${nextValue ? "Activo" : "Inactivo"}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleApplyTaxRate = async () => {
    const parsedRate = Number(taxRateDraft);
    setBusy(true);
    try {
      const res = await upsertTrxConfigAction({
        defaultTaxRate: parsedRate,
      });
      if (!res.ok) {
        notify(res.message, "error");
        return;
      }
      setConfig(res.data);
      notify(`Tasa de impuesto actualizada a ${res.data.defaultTaxRate}%.`);
    } finally {
      setBusy(false);
    }
  };

  const handleCopySql = (fileKey: SqlFileKey) => {
    const content = sqlFiles[fileKey];
    const fileName =
      fileKey === "schema"
        ? "001_schema.sql"
        : fileKey === "rpc"
          ? "002_rpc.sql"
          : "003_rls.sql";

    if (onCopy) {
      onCopy(content, `${fileName} copiado al portapapeles`);
    } else if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(content);
      notify(`${fileName} copiado al portapapeles`);
    }
    setCopiedSqlKey(fileKey);
    window.setTimeout(() => setCopiedSqlKey(null), 1800);
  };

  // Agrupación de capacidades del manifest por tier
  const manifestByTier = useMemo(() => {
    const groups = {
      ESENCIAL: TRX_CORE_MANIFEST.endpoints.filter(
        (ep) => ep.minTier === "ESENCIAL"
      ),
      CONTROL: TRX_CORE_MANIFEST.endpoints.filter(
        (ep) => ep.minTier === "CONTROL"
      ),
      PRO: TRX_CORE_MANIFEST.endpoints.filter((ep) => ep.minTier === "PRO"),
    };
    return groups;
  }, []);

  const postedPayments = useMemo(
    () => payments.filter((p) => p.status === "POSTED"),
    [payments]
  );

  const filteredPayCategories = useMemo(
    () =>
      categories.filter((c) =>
        payDirection === "IN" ? c.kind === "INCOME" : c.kind === "EXPENSE"
      ),
    [categories, payDirection]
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
          "Esquema relacional completo con índice único parcial anti-doble turno OPEN, claves de idempotencia y bitácora inmutable.",
      },
      rpc: {
        fileName: "002_rpc.sql",
        path: "src/modules/trx-core/sql/002_rpc.sql",
        badge: "5 RPCs atómicas · FOR UPDATE",
        summary:
          "Funciones PL/pgSQL atómicas para numeración secuencial, creación de orden con pago mixto, cobro/reembolso, soft-void y transferencias sin deadlocks.",
      },
      rls: {
        fileName: "003_rls.sql",
        path: "src/modules/trx-core/sql/003_rls.sql",
        badge: "Row Level Security · Multi-org",
        summary:
          "Políticas de aislamiento por org_id sobre las 10 tablas trx_*, bitácora solo lectura/inserción y ganchos documentados para auth-rbac.",
      },
    };
    return map[activeSqlFile];
  }, [activeSqlFile]);

  const currentSqlContent = sqlFiles[activeSqlFile];
  const currentSqlLines = currentSqlContent.split("\n").length;

  return (
    <div className="space-y-6">
      {/* Barra interna de pestañas solo si el componente se usa de forma independiente */}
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
            Explorador y Demo en Vivo
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "commercial"}
            onClick={() => setActiveTab("commercial")}
            className={`lab-tab-btn whitespace-nowrap shrink-0 ${
              activeTab === "commercial" ? "is-active" : ""
            }`}
            onKeyDown={() => undefined}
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

      {/* Banner inline de retroalimentación */}
      {feedback && (
        <div
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-xs sm:text-sm ${
            feedback.type === "error"
              ? "bg-[#832158]/8 border-[#832158]/30 text-[#832158]"
              : "bg-[#0D5C54]/8 border-[#0D5C54]/25 text-[#0D5C54]"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {feedback.type === "error" ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <Check className="w-4 h-4 shrink-0" />
            )}
            <span className="font-medium truncate">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 opacity-70 hover:opacity-100"
            aria-label="Cerrar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 1: EXPLORADOR Y DEMO EN VIVO (SANDBOX)
      ===================================================================== */}
      {activeTab === "sandbox" && (
        <div className="space-y-6">
          {/* 1. KPIs vivos + estado de cuentas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <ArchitectPanel rail="left" className="p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#4B555B]">
                <span className="font-medium">Caja activa (esperado)</span>
                <Wallet className="w-4 h-4 text-[#0D5C54]" />
              </div>
              <div className="text-2xl font-display font-semibold tabular-nums text-[#13191B]">
                {loading
                  ? "—"
                  : openSessionSummary
                    ? formatMoney(openSessionSummary.expectedAmount, currency)
                    : formatMoney(0, currency)}
              </div>
              <div className="flex items-center justify-between text-xs text-[#788288]">
                <span className="truncate">
                  {primaryOpenSession
                    ? (accountById.get(primaryOpenSession.accountId)?.name ??
                      "Caja abierta")
                    : "Sin turno abierto"}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md font-medium border ${
                    primaryOpenSession
                      ? "bg-[#0D5C54]/10 text-[#0D5C54] border-[#0D5C54]/20"
                      : "bg-[#13191B]/6 text-[#4B555B] border-[#13191B]/12"
                  }`}
                >
                  {primaryOpenSession ? "Abierta" : "Cerrada"}
                </span>
              </div>
            </ArchitectPanel>

            <ArchitectPanel rail="left" className="p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#4B555B]">
                <span className="font-medium">Ingresos del día</span>
                <ArrowDownLeft className="w-4 h-4 text-[#0D5C54]" />
              </div>
              <div className="text-2xl font-display font-semibold tabular-nums text-[#0D5C54]">
                {loading
                  ? "—"
                  : formatMoney(dailyReport?.totalIncome ?? 0, currency)}
              </div>
              <div className="text-xs text-[#788288] tabular-nums">
                {dailyReport?.ordersCount ?? 0} órdenes ·{" "}
                {dailyReport?.paymentsCount ?? 0} movimientos válidos
              </div>
            </ArchitectPanel>

            <ArchitectPanel rail="left" className="p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#4B555B]">
                <span className="font-medium">Egresos del día</span>
                <ArrowUpRight className="w-4 h-4 text-[#832158]" />
              </div>
              <div className="text-2xl font-display font-semibold tabular-nums text-[#832158]">
                {loading
                  ? "—"
                  : formatMoney(dailyReport?.totalExpense ?? 0, currency)}
              </div>
              <div className="text-xs text-[#788288] tabular-nums">
                Flujo neto:{" "}
                <strong className="text-[#13191B]">
                  {formatMoney(dailyReport?.netCashFlow ?? 0, currency)}
                </strong>
              </div>
            </ArchitectPanel>

            <ArchitectPanel rail="left" className="p-5 space-y-2">
              <div className="flex items-center justify-between text-xs text-[#4B555B]">
                <span className="font-medium">Cuentas por cobrar</span>
                <Clock className="w-4 h-4 text-[#166088]" />
              </div>
              <div className="text-2xl font-display font-semibold tabular-nums text-[#166088]">
                {loading ? "—" : formatMoney(totalReceivableAmount, currency)}
              </div>
              <div className="text-xs text-[#788288] tabular-nums">
                {receivables.length}{" "}
                {receivables.length === 1
                  ? "orden pendiente"
                  : "órdenes pendientes"}
              </div>
            </ArchitectPanel>
          </div>

          {/* 2. Saldos por cuenta + botón reiniciar mock */}
          <ArchitectPanel className="p-4 sm:p-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold text-[#4B555B] pr-1">
                  Saldos en memoria:
                </span>
                {accounts.map((acc) => {
                  const hasOpen = openSessionByAccount.has(acc.id);
                  return (
                    <div
                      key={acc.id}
                      className="flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12"
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          hasOpen ? "bg-[#0D5C54]" : "bg-[#166088]/50"
                        }`}
                      />
                      <div className="leading-tight">
                        <span className="block text-xs font-semibold text-[#13191B]">
                          {acc.name}
                        </span>
                        <span className="text-[11px] text-[#788288]">
                          {ACCOUNT_TYPE_LABELS[acc.type]}
                        </span>
                      </div>
                      <span className="pl-2 border-l border-[#13191B]/10 text-sm font-display font-semibold tabular-nums text-[#13191B]">
                        {formatMoney(acc.currentBalance, acc.currency)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleResetDemo}
                className="inline-flex items-center gap-2 self-start md:self-auto px-3.5 py-2 text-xs font-semibold text-[#4B555B] bg-[#F8F9FA] border border-[#13191B]/16 rounded-xl hover:border-[#832158] hover:text-[#832158] transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`}
                />
                Reiniciar demo
              </button>
            </div>
          </ArchitectPanel>

          {/* 3. Área principal: Acciones rápidas (izq) + Órdenes y Movimientos (der) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Panel izquierdo: Consola interactiva de operaciones */}
            <ArchitectPanel rail="left" className="xl:col-span-5 p-5 sm:p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-display font-semibold text-[#13191B]">
                    Simulador transaccional en vivo
                  </h2>
                  <p className="text-xs text-[#4B555B] mt-0.5">
                    Ejecuta casos de uso reales contra{" "}
                    <code className="text-[#13191B] font-medium">actions.ts</code>{" "}
                    con validadores y recálculo en servidor.
                  </p>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-md bg-[#166088]/10 text-[#166088] shrink-0">
                  Modo mock
                </span>
              </div>

              {/* Selector de acción rápida */}
              <div className="grid grid-cols-2 sm:grid-cols-5 xl:grid-cols-3 gap-2">
                {(
                  [
                    { id: "order", label: "Nueva orden", icon: Plus },
                    { id: "payment", label: "Pago o gasto", icon: Receipt },
                    {
                      id: "transfer",
                      label: "Transferir",
                      icon: ArrowLeftRight,
                    },
                    { id: "void", label: "Anular pago", icon: Ban },
                    {
                      id: "session",
                      label: primaryOpenSession ? "Cerrar caja" : "Abrir caja",
                      icon: primaryOpenSession ? Lock : Unlock,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = actionMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActionMode(item.id)}
                      className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border transition-all ${
                        active
                          ? "bg-[#832158] text-white border-[#832158] shadow-sm"
                          : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14 hover:border-[#13191B]/35 hover:text-[#13191B]"
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* --- FORMULARIO 1: NUEVA ORDEN CON PAGO MIXTO --- */}
              {actionMode === "order" && (
                <div className="space-y-4 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Cliente
                      </label>
                      <input
                        type="text"
                        value={orderCustomer}
                        onChange={(e) => setOrderCustomer(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B] focus:outline-none focus:border-[#832158]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Categoría de ingreso
                      </label>
                      <select
                        value={orderCategoryId}
                        onChange={(e) => setOrderCategoryId(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B] focus:outline-none focus:border-[#832158]"
                      >
                        {categories
                          .filter((c) => c.kind === "INCOME")
                          .map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  {/* Ítems de la orden */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#13191B]">
                        Ítems del pedido
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setOrderItems((prev) => [
                            ...prev,
                            {
                              id: `item-${Date.now()}`,
                              description: "Ítem adicional",
                              quantity: "1",
                              unitPrice: "100",
                              discountAmount: "0",
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#832158] hover:underline"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Añadir ítem
                      </button>
                    </div>

                    <div className="space-y-2">
                      {orderItems.map((item, idx) => (
                        <div
                          key={item.id}
                          className="p-2.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 space-y-2"
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              value={item.description}
                              onChange={(e) =>
                                setOrderItems((prev) =>
                                  prev.map((row) =>
                                    row.id === item.id
                                      ? { ...row, description: e.target.value }
                                      : row
                                  )
                                )
                              }
                              placeholder={`Descripción ítem #${idx + 1}`}
                              className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-[#13191B]/14 rounded-lg focus:outline-none focus:border-[#832158]"
                            />
                            {orderItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setOrderItems((prev) =>
                                    prev.filter((row) => row.id !== item.id)
                                  )
                                }
                                className="p-1.5 text-[#788288] hover:text-[#832158]"
                                aria-label="Eliminar ítem"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-2">
                            <div>
                              <span className="block text-[10px] text-[#788288] mb-0.5">
                                Cant.
                              </span>
                              <input
                                type="number"
                                min="0.01"
                                step="1"
                                value={item.quantity}
                                onChange={(e) =>
                                  setOrderItems((prev) =>
                                    prev.map((row) =>
                                      row.id === item.id
                                        ? { ...row, quantity: e.target.value }
                                        : row
                                    )
                                  )
                                }
                                className="w-full px-2 py-1 text-xs tabular-nums bg-white border border-[#13191B]/14 rounded-lg focus:outline-none focus:border-[#832158]"
                              />
                            </div>
                            <div>
                              <span className="block text-[10px] text-[#788288] mb-0.5">
                                Precio ({currency})
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                value={item.unitPrice}
                                onChange={(e) =>
                                  setOrderItems((prev) =>
                                    prev.map((row) =>
                                      row.id === item.id
                                        ? { ...row, unitPrice: e.target.value }
                                        : row
                                    )
                                  )
                                }
                                className="w-full px-2 py-1 text-xs tabular-nums bg-white border border-[#13191B]/14 rounded-lg focus:outline-none focus:border-[#832158]"
                              />
                            </div>
                            <div>
                              <span className="block text-[10px] text-[#788288] mb-0.5">
                                Descuento
                              </span>
                              <input
                                type="number"
                                min="0"
                                step="0.5"
                                value={item.discountAmount}
                                onChange={(e) =>
                                  setOrderItems((prev) =>
                                    prev.map((row) =>
                                      row.id === item.id
                                        ? {
                                            ...row,
                                            discountAmount: e.target.value,
                                          }
                                        : row
                                    )
                                  )
                                }
                                className="w-full px-2 py-1 text-xs tabular-nums bg-white border border-[#13191B]/14 rounded-lg focus:outline-none focus:border-[#832158]"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Pago mixto: Efectivo + QR */}
                  <div className="p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/14 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#13191B]">
                        Pago inicial mixto (Efectivo + QR)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setCashAmount(String(liveOrderTotals.totalAmount));
                          setQrAmount("0");
                        }}
                        className="text-[11px] font-semibold text-[#166088] hover:underline"
                      >
                        Cubrir total en efectivo
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-[#4B555B]">
                          Efectivo (CASH)
                        </label>
                        <select
                          value={cashAccountId}
                          onChange={(e) => setCashAccountId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#13191B]/14 rounded-lg"
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={cashAmount}
                          onChange={(e) => setCashAmount(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-white border border-[#13191B]/14 rounded-lg focus:outline-none focus:border-[#832158]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-medium text-[#4B555B]">
                          QR Bancario (QR)
                        </label>
                        <select
                          value={qrAccountId}
                          onChange={(e) => setQrAccountId(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#13191B]/14 rounded-lg"
                        >
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={qrAmount}
                          onChange={(e) => setQrAmount(e.target.value)}
                          className="w-full px-2.5 py-1.5 text-xs tabular-nums bg-white border border-[#13191B]/14 rounded-lg focus:outline-none focus:border-[#832158]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Resumen en vivo (calculateOrderTotals) */}
                  <div className="p-3.5 rounded-xl bg-white border border-[#13191B]/14 space-y-1.5 text-xs">
                    <div className="flex justify-between text-[#4B555B]">
                      <span>Subtotal bruto</span>
                      <span className="tabular-nums font-medium">
                        {formatMoney(liveOrderTotals.subtotal, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#4B555B]">
                      <span>Descuentos</span>
                      <span className="tabular-nums font-medium">
                        - {formatMoney(liveOrderTotals.discountTotal, currency)}
                      </span>
                    </div>
                    {config.enableTax && (
                      <div className="flex justify-between text-[#166088]">
                        <span>Impuesto ({config.defaultTaxRate}%)</span>
                        <span className="tabular-nums font-medium">
                          + {formatMoney(liveOrderTotals.taxTotal, currency)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-display font-semibold text-[#13191B] pt-1.5 border-t border-[#13191B]/10">
                      <span>Total calculado</span>
                      <span className="tabular-nums">
                        {formatMoney(liveOrderTotals.totalAmount, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#0D5C54]">
                      <span>Pago inicial (Efectivo + QR)</span>
                      <span className="tabular-nums font-semibold">
                        {formatMoney(liveInitialPaid, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[#832158]">
                      <span>Saldo pendiente (balanceDue)</span>
                      <span className="tabular-nums font-semibold">
                        {formatMoney(liveOrderBalanceDue, currency)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCreateOrder}
                    className="w-full py-2.5 px-4 bg-[#832158] text-white text-sm font-semibold btn-asymmetric hover:opacity-95 disabled:opacity-50"
                  >
                    {busy ? "Procesando orden..." : "Crear orden y registrar pagos"}
                  </button>
                </div>
              )}

              {/* --- FORMULARIO 2: REGISTRAR PAGO / ABONO O GASTO --- */}
              {actionMode === "payment" && (
                <div className="space-y-3.5 pt-1">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setPayDirection("IN");
                        const firstIn = categories.find(
                          (c) => c.kind === "INCOME"
                        );
                        if (firstIn) setPayCategoryId(firstIn.id);
                      }}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                        payDirection === "IN"
                          ? "bg-[#0D5C54] text-white border-[#0D5C54]"
                          : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                      }`}
                    >
                      Ingreso o abono (IN)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPayDirection("OUT");
                        setPayOrderId("");
                        const firstOut = categories.find(
                          (c) => c.kind === "EXPENSE"
                        );
                        if (firstOut) setPayCategoryId(firstOut.id);
                      }}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                        payDirection === "OUT"
                          ? "bg-[#832158] text-white border-[#832158]"
                          : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                      }`}
                    >
                      Egreso o gasto (OUT)
                    </button>
                  </div>

                  {payDirection === "IN" && (
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Vincular a orden pendiente (opcional)
                      </label>
                      <select
                        value={payOrderId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setPayOrderId(id);
                          const ord = receivables.find((o) => o.id === id);
                          if (ord) setPayAmount(String(ord.balanceDue));
                        }}
                        className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B] focus:outline-none focus:border-[#832158]"
                      >
                        <option value="">Ingreso directo sin orden</option>
                        {receivables.map((ord) => (
                          <option key={ord.id} value={ord.id}>
                            {ord.code} · {ord.customerName ?? "Sin cliente"} (Saldo{" "}
                            {formatMoney(ord.balanceDue, ord.currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Cuenta
                      </label>
                      <select
                        value={payAccountId}
                        onChange={(e) => setPayAccountId(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({formatMoney(a.currentBalance, a.currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Método de pago
                      </label>
                      <select
                        value={payMethod}
                        onChange={(e) =>
                          setPayMethod(e.target.value as PaymentMethod)
                        }
                        className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Monto ({currency})
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.5"
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm tabular-nums bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Categoría
                      </label>
                      <select
                        value={payCategoryId}
                        onChange={(e) => setPayCategoryId(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg"
                      >
                        {filteredPayCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Comprobante (opcional)
                      </label>
                      <input
                        type="text"
                        value={payReference}
                        onChange={(e) => setPayReference(e.target.value)}
                        placeholder="Ej. QR-90411"
                        className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Nota
                      </label>
                      <input
                        type="text"
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                        placeholder="Detalle del movimiento"
                        className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRegisterPayment}
                    className="w-full py-2.5 px-4 bg-[#832158] text-white text-sm font-semibold btn-asymmetric hover:opacity-95 disabled:opacity-50"
                  >
                    {busy
                      ? "Registrando..."
                      : payDirection === "IN"
                        ? "Registrar ingreso o abono"
                        : "Registrar gasto operativo"}
                  </button>
                </div>
              )}

              {/* --- FORMULARIO 3: TRANSFERENCIA ENTRE CAJAS --- */}
              {actionMode === "transfer" && (
                <div className="space-y-3.5 pt-1">
                  <div className="p-3 rounded-xl bg-[#166088]/8 border border-[#166088]/20 text-xs text-[#166088]">
                    Las transferencias internas ajustan saldos y el arqueo de
                    caja, pero <strong>no inflan</strong> los totales de
                    ingresos ni gastos del día.
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Cuenta origen
                      </label>
                      <select
                        value={transferFromId}
                        onChange={(e) => setTransferFromId(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({formatMoney(a.currentBalance, a.currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#4B555B] mb-1">
                        Cuenta destino
                      </label>
                      <select
                        value={transferToId}
                        onChange={(e) => setTransferToId(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({formatMoney(a.currentBalance, a.currency)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#4B555B] mb-1">
                      Monto a transferir ({currency})
                    </label>
                    <input
                      type="number"
                      min="0.01"
                      step="1"
                      value={transferAmount}
                      onChange={(e) => setTransferAmount(e.target.value)}
                      className="w-full px-3 py-2 text-sm tabular-nums bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#4B555B] mb-1">
                      Motivo o referencia
                    </label>
                    <input
                      type="text"
                      value={transferNotes}
                      onChange={(e) => setTransferNotes(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleTransfer}
                    className="w-full py-2.5 px-4 bg-[#832158] text-white text-sm font-semibold btn-asymmetric hover:opacity-95 disabled:opacity-50"
                  >
                    {busy ? "Transfiriendo..." : "Ejecutar transferencia interna"}
                  </button>
                </div>
              )}

              {/* --- FORMULARIO 4: ANULAR PAGO (SOFT-VOID) --- */}
              {actionMode === "void" && (
                <div className="space-y-3.5 pt-1">
                  <div className="p-3 rounded-xl bg-[#832158]/8 border border-[#832158]/20 text-xs text-[#832158]">
                    Ningún pago se borra físicamente: el <strong>Soft-Void</strong>{" "}
                    exige motivo auditable (mín. 5 caracteres), revierte la
                    cuenta y recalcula la orden asociada.
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#4B555B] mb-1">
                      Pago activo a anular
                    </label>
                    <select
                      value={voidPaymentId}
                      onChange={(e) => setVoidPaymentId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg"
                    >
                      {postedPayments.length === 0 && (
                        <option value="">No hay pagos activos disponibles</option>
                      )}
                      {postedPayments.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.direction === "IN" ? "IN" : "OUT"} ·{" "}
                          {formatMoney(p.amount, p.currency)} ·{" "}
                          {METHOD_LABELS[p.method]} ·{" "}
                          {p.referenceCode ?? p.notes ?? p.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#4B555B] mb-1">
                      Motivo obligatorio de anulación
                    </label>
                    <textarea
                      rows={2}
                      value={voidReason}
                      onChange={(e) => setVoidReason(e.target.value)}
                      placeholder="Ej. Cobro duplicado por error de digitación en mostrador"
                      className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={busy || !voidPaymentId}
                    onClick={handleVoidPayment}
                    className="w-full py-2.5 px-4 bg-[#832158] text-white text-sm font-semibold btn-asymmetric hover:opacity-95 disabled:opacity-50"
                  >
                    {busy ? "Anulando pago..." : "Confirmar anulación (Soft-Void)"}
                  </button>
                </div>
              )}

              {/* --- FORMULARIO 5: ABRIR / CERRAR CAJA CON ARQUEO --- */}
              {actionMode === "session" && (
                <div className="space-y-3.5 pt-1">
                  <div>
                    <label className="block text-xs font-medium text-[#4B555B] mb-1">
                      Cuenta de caja
                    </label>
                    <select
                      value={sessionAccountId}
                      onChange={(e) => setSessionAccountId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg"
                    >
                      {accounts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}{" "}
                          {openSessionByAccount.has(a.id)
                            ? "· Turno OPEN"
                            : "· Sin turno"}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedAccountOpenSession && openSessionSummary &&
                  openSessionSummary.session.id ===
                    selectedAccountOpenSession.id ? (
                    <div className="space-y-3">
                      <div className="p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/14 space-y-1.5 text-xs">
                        <div className="flex justify-between text-[#4B555B]">
                          <span>Fondo de apertura</span>
                          <span className="tabular-nums font-medium">
                            {formatMoney(
                              openSessionSummary.session.openingAmount,
                              currency
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#0D5C54]">
                          <span>Ingresos del turno</span>
                          <span className="tabular-nums font-medium">
                            + {formatMoney(openSessionSummary.totalIn, currency)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#832158]">
                          <span>Egresos del turno</span>
                          <span className="tabular-nums font-medium">
                            - {formatMoney(openSessionSummary.totalOut, currency)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#166088]">
                          <span>Transferencias netas</span>
                          <span className="tabular-nums font-medium">
                            {formatMoney(
                              roundMoney(
                                openSessionSummary.transfersIn -
                                  openSessionSummary.transfersOut
                              ),
                              currency
                            )}
                          </span>
                        </div>
                        <div className="flex justify-between text-sm font-display font-semibold text-[#13191B] pt-1.5 border-t border-[#13191B]/10">
                          <span>Saldo esperado (expectedBalance)</span>
                          <span className="tabular-nums">
                            {formatMoney(
                              openSessionSummary.expectedAmount,
                              currency
                            )}
                          </span>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#4B555B] mb-1">
                          Saldo físico contado (actualBalance)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={actualBalanceInput}
                          onChange={(e) => setActualBalanceInput(e.target.value)}
                          className="w-full px-3 py-2 text-sm tabular-nums bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                        />
                      </div>

                      {liveArqueo && (
                        <div
                          className={`p-3 rounded-xl border text-xs flex items-center justify-between ${
                            liveArqueo.status === "BALANCED"
                              ? "bg-[#0D5C54]/10 border-[#0D5C54]/25 text-[#0D5C54]"
                              : liveArqueo.status === "OVERAGE"
                                ? "bg-[#166088]/10 border-[#166088]/25 text-[#166088]"
                                : "bg-[#832158]/10 border-[#832158]/25 text-[#832158]"
                          }`}
                        >
                          <span className="font-semibold">
                            Arqueo:{" "}
                            {liveArqueo.status === "BALANCED"
                              ? "Cuadrada"
                              : liveArqueo.status === "OVERAGE"
                                ? "Sobrante"
                                : "Faltante"}
                          </span>
                          <span className="font-display font-semibold tabular-nums text-sm">
                            {liveArqueo.difference >= 0 ? "+" : ""}
                            {formatMoney(liveArqueo.difference, currency)}
                          </span>
                        </div>
                      )}

                      <div>
                        <label className="block text-xs font-medium text-[#4B555B] mb-1">
                          Observaciones de cierre
                        </label>
                        <input
                          type="text"
                          value={sessionNotes}
                          onChange={(e) => setSessionNotes(e.target.value)}
                          placeholder="Ej. Cierre turno tarde conforme"
                          className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                        />
                      </div>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCloseSession}
                        className="w-full py-2.5 px-4 bg-[#832158] text-white text-sm font-semibold btn-asymmetric hover:opacity-95 disabled:opacity-50"
                      >
                        {busy ? "Cerrando caja..." : "Cerrar caja y guardar arqueo"}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs text-[#4B555B]">
                        Esta cuenta no tiene un turno abierto. Ingresa el fondo
                        inicial para iniciar un nuevo arqueo.
                      </p>
                      <div>
                        <label className="block text-xs font-medium text-[#4B555B] mb-1">
                          Fondo de apertura ({currency})
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="1"
                          value={openingAmountInput}
                          onChange={(e) => setOpeningAmountInput(e.target.value)}
                          className="w-full px-3 py-2 text-sm tabular-nums bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#4B555B] mb-1">
                          Nota de apertura
                        </label>
                        <input
                          type="text"
                          value={sessionNotes}
                          onChange={(e) => setSessionNotes(e.target.value)}
                          placeholder="Ej. Apertura turno tarde"
                          className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleOpenSession}
                        className="w-full py-2.5 px-4 bg-[#0D5C54] text-white text-sm font-semibold btn-asymmetric hover:opacity-95 disabled:opacity-50"
                      >
                        {busy ? "Abriendo turno..." : "Abrir turno de caja"}
                      </button>
                    </div>
                  )}

                  {lastArqueoMessage && (
                    <div className="p-3 rounded-xl bg-[#F8F9FA] border border-[#13191B]/14 text-xs text-[#13191B]">
                      {lastArqueoMessage}
                    </div>
                  )}
                </div>
              )}
            </ArchitectPanel>

            {/* Panel derecho: Órdenes y Movimientos en vivo */}
            <div className="xl:col-span-7 space-y-6">
              {/* Lista de órdenes */}
              <ArchitectPanel className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-display font-semibold text-[#13191B]">
                      Órdenes y cobranzas
                    </h3>
                    <p className="text-xs text-[#4B555B]">
                      Haz clic en &ldquo;Cobrar&rdquo; sobre una orden pendiente
                      para precargar un abono.
                    </p>
                  </div>
                  <span className="text-xs font-semibold tabular-nums text-[#4B555B]">
                    {orders.length} registros
                  </span>
                </div>

                <div className="overflow-x-auto custom-scroll">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#13191B]/12 text-[11px] font-semibold text-[#788288]">
                        <th className="py-2 pr-3">Código y cliente</th>
                        <th className="py-2 px-2 text-right">Total</th>
                        <th className="py-2 px-2 text-right">Abonado</th>
                        <th className="py-2 px-2 text-right">Saldo</th>
                        <th className="py-2 pl-2 text-right">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#13191B]/8 text-xs">
                      {orders.map((ord) => (
                        <tr key={ord.id} className="hover:bg-[#F8F9FA]/80">
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-[#13191B] tabular-nums">
                              {ord.code}
                            </div>
                            <div className="text-[11px] text-[#4B555B]">
                              {ord.customerName ?? "Cliente mostrador"} ·{" "}
                              {formatTime(ord.createdAt)}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums font-medium text-[#13191B]">
                            {formatMoney(ord.totalAmount, ord.currency)}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums text-[#0D5C54]">
                            {formatMoney(ord.paidAmount, ord.currency)}
                          </td>
                          <td className="py-2.5 px-2 text-right tabular-nums font-semibold text-[#832158]">
                            {formatMoney(ord.balanceDue, ord.currency)}
                          </td>
                          <td className="py-2.5 pl-2 text-right">
                            <div className="inline-flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getOrderBadgeClasses(ord.paymentStatus)}`}
                              >
                                {ord.paymentStatus}
                              </span>
                              {(ord.paymentStatus === "PENDING" ||
                                ord.paymentStatus === "PARTIAL") && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionMode("payment");
                                    setPayDirection("IN");
                                    setPayOrderId(ord.id);
                                    setPayAmount(String(ord.balanceDue));
                                  }}
                                  className="text-[11px] font-semibold text-[#166088] hover:underline"
                                >
                                  Cobrar
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </ArchitectPanel>

              {/* Lista de movimientos + transferencias */}
              <ArchitectPanel className="p-5 sm:p-6 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-display font-semibold text-[#13191B]">
                      Movimientos monetarios (IN y OUT)
                    </h3>
                    <p className="text-xs text-[#4B555B]">
                      Trazabilidad por cuenta, método y estado (POSTED o VOIDED).
                    </p>
                  </div>
                  <span className="text-xs font-semibold tabular-nums text-[#4B555B]">
                    {payments.length} pagos · {transfers.length} transf.
                  </span>
                </div>

                <div className="overflow-x-auto custom-scroll">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#13191B]/12 text-[11px] font-semibold text-[#788288]">
                        <th className="py-2 pr-3">Movimiento</th>
                        <th className="py-2 px-2">Cuenta y método</th>
                        <th className="py-2 px-2 text-right">Monto</th>
                        <th className="py-2 pl-2 text-right">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#13191B]/8 text-xs">
                      {payments.slice(0, 12).map((pay) => (
                        <tr key={pay.id} className="hover:bg-[#F8F9FA]/80">
                          <td className="py-2.5 pr-3">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-semibold ${
                                  pay.direction === "IN"
                                    ? "text-[#0D5C54]"
                                    : "text-[#832158]"
                                }`}
                              >
                                {pay.direction === "IN" ? "Ingreso" : "Egreso"}
                              </span>
                              {pay.referenceCode && (
                                <span className="text-[11px] text-[#788288] tabular-nums">
                                  · {pay.referenceCode}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#4B555B] truncate max-w-[260px]">
                              {pay.status === "VOIDED" && pay.voidReason
                                ? `Motivo anulación: ${pay.voidReason}`
                                : (pay.notes ?? formatTime(pay.createdAt))}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 text-[#4B555B]">
                            <div className="font-medium text-[#13191B]">
                              {accountById.get(pay.accountId)?.name ?? "Cuenta"}
                            </div>
                            <div className="text-[11px] text-[#788288]">
                              {METHOD_LABELS[pay.method]}
                            </div>
                          </td>
                          <td
                            className={`py-2.5 px-2 text-right tabular-nums font-semibold ${
                              pay.status === "VOIDED"
                                ? "text-[#788288] line-through"
                                : pay.direction === "IN"
                                  ? "text-[#0D5C54]"
                                  : "text-[#832158]"
                            }`}
                          >
                            {pay.direction === "IN" ? "+" : "-"}{" "}
                            {formatMoney(pay.amount, pay.currency)}
                          </td>
                          <td className="py-2.5 pl-2 text-right">
                            <div className="inline-flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getPaymentBadgeClasses(pay.status)}`}
                              >
                                {pay.status}
                              </span>
                              {pay.status === "POSTED" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionMode("void");
                                    setVoidPaymentId(pay.id);
                                  }}
                                  className="text-[11px] font-semibold text-[#832158] hover:underline"
                                >
                                  Anular
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {transfers.length > 0 && (
                  <div className="pt-3 border-t border-[#13191B]/10 space-y-2">
                    <span className="block text-xs font-semibold text-[#166088]">
                      Transferencias internas recientes (neutras en resultados)
                    </span>
                    <div className="space-y-1.5">
                      {transfers.slice(0, 4).map((trf) => (
                        <div
                          key={trf.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#F8F9FA] border border-[#13191B]/10 text-xs"
                        >
                          <div className="text-[#13191B]">
                            <strong>
                              {accountById.get(trf.fromAccountId)?.name ??
                                "Origen"}
                            </strong>{" "}
                            →{" "}
                            <strong>
                              {accountById.get(trf.toAccountId)?.name ??
                                "Destino"}
                            </strong>
                            {trf.notes && (
                              <span className="text-[#788288]">
                                {" "}
                                · {trf.notes}
                              </span>
                            )}
                          </div>
                          <span className="font-display font-semibold tabular-nums text-[#166088]">
                            {formatMoney(trf.amount, trf.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </ArchitectPanel>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 2: MATRIZ COMERCIAL Y SWITCHES (TRX_CONFIG)
      ===================================================================== */}
      {activeTab === "commercial" && (
        <div className="space-y-6">
          {/* Switches vivos de TRX_CONFIG */}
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
                    Cambia las reglas del módulo en vivo sin tocar código y
                    prueba el impacto inmediato en la pestaña Explorador.
                  </p>
                </div>
              </div>
              <span className="text-xs font-medium text-[#4B555B] tabular-nums">
                Prefijo: <strong>{config.orderCodePrefix}</strong> · Moneda:{" "}
                <strong>{config.defaultCurrency}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {CONFIG_SWITCHES.map((sw) => {
                const isOn = config[sw.key];
                return (
                  <div
                    key={sw.key}
                    className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 flex items-start justify-between gap-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-[#13191B]">
                          {sw.label}
                        </span>
                        <code className="text-[11px] text-[#788288]">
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
                      disabled={busy}
                      onClick={() => handleToggleConfig(sw.key)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        isOn ? "bg-[#0D5C54]" : "bg-[#13191B]/20"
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

              {/* Tasa de impuesto configurable */}
              <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-[#13191B]">
                    Tasa de impuesto por defecto (%)
                  </span>
                  <p className="text-xs text-[#4B555B]">
                    Se aplica automáticamente en{" "}
                    <code>calculateOrderTotals</code> cuando{" "}
                    <code>enableTax</code> está activo.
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
                    className="w-20 px-2.5 py-1.5 text-sm tabular-nums bg-white border border-[#13191B]/18 rounded-lg focus:outline-none focus:border-[#832158]"
                  />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleApplyTaxRate}
                    className="px-3 py-1.5 text-xs font-semibold bg-[#13191B] text-white rounded-lg hover:bg-[#832158] transition-colors disabled:opacity-50"
                  >
                    Aplicar
                  </button>
                </div>
              </div>
            </div>
          </ArchitectPanel>

          {/* Matriz de capacidades por nivel desde manifest.ts */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {(
              [
                {
                  tierKey: "ESENCIAL" as const,
                  title: "Esencial",
                  accent: "#0D5C54",
                  subtitle: "Operación diaria base y registro de caja",
                },
                {
                  tierKey: "CONTROL" as const,
                  title: "Control",
                  accent: "#166088",
                  subtitle: "Turnos, arqueos, cuentas por cobrar y reportes",
                },
                {
                  tierKey: "PRO" as const,
                  title: "Pro",
                  accent: "#832158",
                  subtitle: "Transferencias, soft-void, reembolsos y auditoría",
                },
              ] as const
            ).map((plan) => {
              const endpoints = manifestByTier[plan.tierKey];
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
                      {endpoints.length}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {endpoints.map((ep) => (
                      <div
                        key={ep.id}
                        className="p-3 rounded-xl bg-[#F8F9FA] border border-[#13191B]/10 space-y-1"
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
                        <div className="pt-1 text-[10px] text-[#788288] font-mono truncate">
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
              <div className="w-9 h-9 rounded-xl bg-[#0D5C54]/10 text-[#0D5C54] flex items-center justify-center shrink-0">
                <Database className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-lg font-display font-semibold text-[#13191B]">
                  Esquema SQL, RPCs Atómicas y Políticas RLS
                </h2>
                <p className="text-xs text-[#4B555B] mt-0.5">
                  Scripts idempotentes listos para ejecutar en Supabase o
                  PostgreSQL estándar (100% <code>NUMERIC(14,2)</code>, cero{" "}
                  <code>FLOAT</code>).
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
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      active
                        ? "bg-[#832158] text-white border-[#832158]"
                        : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/16 hover:border-[#13191B]/40 hover:text-[#13191B]"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <code className="text-xs font-semibold text-[#13191B]">
                  {currentSqlMeta.path}
                </code>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-[#0D5C54]/10 text-[#0D5C54]">
                  {currentSqlMeta.badge}
                </span>
                <span className="text-[11px] text-[#788288] tabular-nums">
                  {currentSqlLines} líneas
                </span>
              </div>
              <p className="text-xs text-[#4B555B]">{currentSqlMeta.summary}</p>
            </div>

            <button
              type="button"
              onClick={() => handleCopySql(activeSqlFile)}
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

          <pre className="p-4 sm:p-5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/14 text-xs text-[#13191B] leading-relaxed overflow-auto max-h-[540px] custom-scroll font-mono">
            <code>{currentSqlContent}</code>
          </pre>
        </ArchitectPanel>
      )}
    </div>
  );
}
