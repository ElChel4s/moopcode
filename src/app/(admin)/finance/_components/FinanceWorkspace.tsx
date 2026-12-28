"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { ToastBanner } from "@/core/ui/molecules/ToastBanner";
import {
  createFinancialMovementAction,
  markHostingPaidAction,
} from "../actions";
import type {
  BillingStatusFilter,
  BillingSubView,
  DevBalanceItem,
  ExpenseCategory,
  FinanceWorkspaceData,
  HostingSubscription,
  HostingUrgency,
  IncomeCategory,
  MovementCategory,
  MovementType,
  PaymentMethod,
} from "../_types";

interface FinanceWorkspaceProps {
  initialData: FinanceWorkspaceData;
}

const CATEGORY_LABELS: Record<MovementCategory, string> = {
  DEV_ANTICIPO: "Adelanto de proyecto",
  DEV_SALDO: "Saldo de desarrollo",
  HOSTING_MENSUAL: "Hosting mensual",
  AJUSTE_POST_GARANTIA: "Ajuste post-garantía",
  MODULO_EXTRA: "Módulo o ajuste extra",
  VPS_INFRA: "Servidor VPS y Docker",
  DOMINIOS: "Dominios y DNS",
  API_IA: "APIs de IA",
  SUPABASE_PRO: "Base de datos Supabase",
  OTROS_GASTOS: "Otros gastos operativos",
};

const INCOME_CATEGORIES: readonly IncomeCategory[] = [
  "DEV_ANTICIPO",
  "DEV_SALDO",
  "HOSTING_MENSUAL",
  "AJUSTE_POST_GARANTIA",
  "MODULO_EXTRA",
];

const EXPENSE_CATEGORIES: readonly ExpenseCategory[] = [
  "VPS_INFRA",
  "DOMINIOS",
  "API_IA",
  "SUPABASE_PRO",
  "OTROS_GASTOS",
];

const PAGE_SIZE = 10;

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1 + deltaMonths, 1)
  );
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function formatMonthMeta(monthKey: string): { label: string; short: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return { label: monthKey, short: monthKey };
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 15));
  const rawMonth = new Intl.DateTimeFormat("es-BO", {
    month: "long",
    timeZone: "UTC",
  }).format(dt);
  const short = rawMonth.charAt(0).toUpperCase() + rawMonth.slice(1);
  return {
    short,
    label: `${short} ${match[1]}`,
  };
}

export function FinanceWorkspace({ initialData }: FinanceWorkspaceProps) {
  const router = useRouter();
  const [isRefreshing, startTransition] = useTransition();

  const {
    movements,
    devBalances,
    hostings,
    collectionLogs,
    clientOptions,
    todayIso,
    currentMonthKey,
  } = initialData;

  const [activeTab, setActiveTab] = useState<"ledger" | "billing">("ledger");

  // Pestaña 1: Caja y Movimientos
  const [showChart, setShowChart] = useState(true);
  const [typeFilter, setTypeFilter] = useState<"todos" | MovementType>("todos");
  const [monthFilter, setMonthFilter] = useState<string>(currentMonthKey);
  const [clientFilter, setClientFilter] = useState<string>("Todos");
  const [ledgerSearch, setLedgerSearch] = useState<string>("");
  const [ledgerPage, setLedgerPage] = useState<number>(1);

  // Pestaña 2: Quién me debe y Hosting
  const [billingSubView, setBillingSubView] =
    useState<BillingSubView>("saldos");
  const [billingSearch, setBillingSearch] = useState<string>("");
  const [billingStatusFilter, setBillingStatusFilter] =
    useState<BillingStatusFilter>("Todos");
  const [billingPage, setBillingPage] = useState<number>(1);
  const [showCollectionLog, setShowCollectionLog] = useState<boolean>(false);

  // Modal "+ Anotar ingreso o gasto"
  const [modalOpen, setModalOpen] = useState(false);
  const [formType, setFormType] = useState<MovementType>("ingreso");
  const [formCategory, setFormCategory] =
    useState<MovementCategory>("DEV_ANTICIPO");
  const [formClientId, setFormClientId] = useState<string>("");
  const [formAmount, setFormAmount] = useState<string>("");
  const [formMethod, setFormMethod] = useState<PaymentMethod>("QR");
  const [formDate, setFormDate] = useState<string>(todayIso);
  const [formDesc, setFormDesc] = useState<string>("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [payingHostingId, setPayingHostingId] = useState<string | null>(null);

  // ToastBanner
  const [toast, setToast] = useState<string | null>(null);
  const notify = (msg: string) => setToast(msg);

  const refreshFromServer = () => {
    startTransition(() => {
      router.refresh();
    });
  };

  // Opciones dinámicas de meses (últimos 3 meses + cualquier mes con movimientos)
  const monthOptions = useMemo(() => {
    const keys = new Set<string>([
      currentMonthKey,
      shiftMonthKey(currentMonthKey, -1),
      shiftMonthKey(currentMonthKey, -2),
    ]);
    for (const mov of movements) {
      if (mov.monthKey) keys.add(mov.monthKey);
    }
    return Array.from(keys)
      .sort((a, b) => b.localeCompare(a))
      .map((value) => ({
        value,
        ...formatMonthMeta(value),
      }));
  }, [movements, currentMonthKey]);

  const clientFilterNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...clientOptions.map((c) => c.name),
          ...movements.map((m) => m.client).filter((n): n is string => Boolean(n)),
        ])
      ).sort(),
    [clientOptions, movements]
  );

  const selectedMonthMeta = useMemo(() => {
    if (monthFilter === "todos") {
      return { label: "Todos los meses", short: "Total" };
    }
    return formatMonthMeta(monthFilter);
  }, [monthFilter]);

  // KPIs dinámicos desde Supabase
  const kpis = useMemo(() => {
    const scope =
      monthFilter === "todos"
        ? movements
        : movements.filter((m) => m.monthKey === monthFilter);
    const income = scope
      .filter((m) => m.type === "ingreso")
      .reduce((a, m) => a + m.amountBs, 0);
    const expense = scope
      .filter((m) => m.type === "gasto")
      .reduce((a, m) => a + m.amountBs, 0);
    const net = income - expense;
    const marginPct = income > 0 ? Math.round((net / income) * 100) : 0;
    const receivable = devBalances.reduce(
      (a, b) => a + Math.max(0, b.totalBs - b.paidBs),
      0
    );
    return { income, expense, net, marginPct, receivable };
  }, [movements, monthFilter, devBalances]);

  // Gráfico mensual compacto (últimos 3 meses cronológicos)
  const monthlyChart = useMemo(() => {
    const chartMonthKeys = [
      shiftMonthKey(currentMonthKey, -2),
      shiftMonthKey(currentMonthKey, -1),
      currentMonthKey,
    ];
    const rows = chartMonthKeys.map((key) => {
      const { label } = formatMonthMeta(key);
      const income = movements
        .filter((x) => x.monthKey === key && x.type === "ingreso")
        .reduce((a, x) => a + x.amountBs, 0);
      const expense = movements
        .filter((x) => x.monthKey === key && x.type === "gasto")
        .reduce((a, x) => a + x.amountBs, 0);
      return { key, label, income, expense, net: income - expense };
    });
    const maxVal = Math.max(
      100,
      ...rows.flatMap((r) => [r.income, r.expense])
    );
    return { rows, maxVal };
  }, [movements, currentMonthKey]);

  // Filtrado y paginación: Caja y Movimientos
  const filteredMovements = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return movements.filter((m) => {
      const matchType = typeFilter === "todos" || m.type === typeFilter;
      const matchMonth =
        monthFilter === "todos" || m.monthKey === monthFilter;
      const matchClient =
        clientFilter === "Todos" ||
        (m.client || "Gasto interno") === clientFilter;
      const matchSearch =
        !q ||
        m.description.toLowerCase().includes(q) ||
        (m.client || "gasto interno").toLowerCase().includes(q) ||
        (CATEGORY_LABELS[m.category] ?? "").toLowerCase().includes(q) ||
        m.method.toLowerCase().includes(q);
      return matchType && matchMonth && matchClient && matchSearch;
    });
  }, [movements, typeFilter, monthFilter, clientFilter, ledgerSearch]);

  const ledgerTotalPages = Math.max(
    1,
    Math.ceil(filteredMovements.length / PAGE_SIZE)
  );
  const safeLedgerPage = Math.min(ledgerPage, ledgerTotalPages);
  const pagedMovements = filteredMovements.slice(
    (safeLedgerPage - 1) * PAGE_SIZE,
    safeLedgerPage * PAGE_SIZE
  );

  // Filtrado y paginación: Saldos de Desarrollo
  const filteredBalances = useMemo(() => {
    const q = billingSearch.trim().toLowerCase();
    return devBalances
      .filter((b) => {
        const remaining = Math.max(0, b.totalBs - b.paidBs);
        const matchStatus =
          billingStatusFilter === "Todos" ||
          (billingStatusFilter === "Urgentes" && remaining > 0) ||
          (billingStatusFilter === "Al día" && remaining === 0);
        const matchSearch =
          !q ||
          b.client.toLowerCase().includes(q) ||
          b.project.toLowerCase().includes(q) ||
          b.city.toLowerCase().includes(q);
        return matchStatus && matchSearch;
      })
      .sort((a, b) => b.totalBs - b.paidBs - (a.totalBs - a.paidBs));
  }, [devBalances, billingSearch, billingStatusFilter]);

  // Filtrado y paginación: Mensualidades de Hosting
  const filteredHostings = useMemo(() => {
    const q = billingSearch.trim().toLowerCase();
    const weight: Record<HostingUrgency, number> = {
      Vencido: 0,
      Próximo: 1,
      Cobrado: 2,
    };
    return hostings
      .filter((h) => {
        const matchStatus =
          billingStatusFilter === "Todos" ||
          (billingStatusFilter === "Urgentes" && h.status !== "Cobrado") ||
          (billingStatusFilter === "Al día" && h.status === "Cobrado");
        const matchSearch =
          !q ||
          h.client.toLowerCase().includes(q) ||
          h.city.toLowerCase().includes(q) ||
          h.planLabel.toLowerCase().includes(q);
        return matchStatus && matchSearch;
      })
      .sort((a, b) => {
        if (weight[a.status] !== weight[b.status]) {
          return weight[a.status] - weight[b.status];
        }
        return a.nextDueDate.localeCompare(b.nextDueDate);
      });
  }, [hostings, billingSearch, billingStatusFilter]);

  const activeBillingCount =
    billingSubView === "saldos"
      ? filteredBalances.length
      : filteredHostings.length;
  const billingTotalPages = Math.max(
    1,
    Math.ceil(activeBillingCount / PAGE_SIZE)
  );
  const safeBillingPage = Math.min(billingPage, billingTotalPages);
  const pagedBalances = filteredBalances.slice(
    (safeBillingPage - 1) * PAGE_SIZE,
    safeBillingPage * PAGE_SIZE
  );
  const pagedHostings = filteredHostings.slice(
    (safeBillingPage - 1) * PAGE_SIZE,
    safeBillingPage * PAGE_SIZE
  );

  // Abrir modal prellenado para "Registrar abono"
  const openAbonoModal = (item: DevBalanceItem) => {
    const remaining = Math.max(0, item.totalBs - item.paidBs);
    setFormType("ingreso");
    setFormCategory("DEV_SALDO");
    setFormClientId(item.id);
    setFormAmount(remaining > 0 ? String(remaining) : "");
    setFormMethod("QR");
    setFormDate(todayIso);
    setFormDesc(`Abono saldo de desarrollo — ${item.client}`);
    setModalOpen(true);
  };

  // Guardar movimiento real en Supabase
  const handleSaveMovement = async (e: FormEvent) => {
    e.preventDefault();
    const amount = Number(formAmount);
    if (!amount || amount <= 0 || !formDesc.trim()) return;

    setIsSubmitting(true);
    try {
      const res = await createFinancialMovementAction({
        type: formType,
        category: formCategory,
        clientId: formClientId || "",
        amountBs: amount,
        method: formMethod,
        date: formDate,
        description: formDesc.trim(),
      });

      if (!res.success) {
        notify(res.error);
        return;
      }

      const monthKey = formDate.slice(0, 7);
      if (monthFilter !== "todos" && monthFilter !== monthKey) {
        setMonthFilter(monthKey);
      }
      setLedgerPage(1);
      setFormAmount("");
      setFormDesc("");
      setFormClientId("");
      setModalOpen(false);
      notify(
        `${
          formType === "ingreso" ? "Ingreso" : "Gasto"
        } de Bs. ${amount.toLocaleString("es-BO")} guardado en Caja`
      );
      refreshFromServer();
    } finally {
      setIsSubmitting(false);
    }
  };

  // Marcar hosting como cobrado (+1 mes y reactivación si aplica)
  const handleMarkHostingPaid = async (sub: HostingSubscription) => {
    if (sub.status === "Cobrado") return;

    setPayingHostingId(sub.id);
    try {
      const res = await markHostingPaidAction(sub.id);
      if (!res.success) {
        notify(res.error);
        return;
      }
      notify(
        `Hosting de ${res.clientName} (Bs. ${res.amountBs.toLocaleString(
          "es-BO"
        )}) cobrado y prorrogado`
      );
      refreshFromServer();
    } finally {
      setPayingHostingId(null);
    }
  };

  const pendingBalancesCount = devBalances.filter(
    (b) => b.totalBs - b.paidBs > 0
  ).length;
  const urgentHostingsCount = hostings.filter(
    (h) => h.status !== "Cobrado"
  ).length;

  return (
    <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8 relative">
      <ToastBanner
        message={toast ?? ""}
        visible={toast !== null}
        onClose={() => setToast(null)}
      />

      {/* =====================================================================
          CABECERA COMPACTA CON RESUMEN HUMANO + 4 KPIs
          ===================================================================== */}
      <header className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-5 border-b border-[#13191B]/15">
        <div className="space-y-0.5 max-w-xl">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#13191B]">
            Finanzas
          </h1>
          <p className="text-xs sm:text-sm text-[#4B555B]">
            {monthFilter === "todos"
              ? "En el historial total"
              : `En ${selectedMonthMeta.label}`}{" "}
            te quedaron{" "}
            <strong className="font-display font-semibold tabular-nums text-[#13191B]">
              Bs. {kpis.net.toLocaleString("es-BO")} netos
            </strong>{" "}
            ({kpis.marginPct}% de ganancia). Tienes{" "}
            <strong className="font-display font-semibold tabular-nums text-[#832158]">
              Bs. {kpis.receivable.toLocaleString("es-BO")} por cobrar
            </strong>
            .
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 sm:gap-5 shrink-0">
          <div className="flex flex-nowrap items-center gap-4 sm:gap-5 shrink-0">
            <div className="shrink-0">
              <span className="block text-[11px] text-[#788288] whitespace-nowrap">
                Entró ({selectedMonthMeta.short})
              </span>
              <span className="font-display text-lg sm:text-xl font-semibold tabular-nums text-[#0D5C54] whitespace-nowrap">
                Bs. {kpis.income.toLocaleString("es-BO")}
              </span>
            </div>
            <div className="h-7 w-px bg-[#13191B]/15 shrink-0" />
            <div className="shrink-0">
              <span className="block text-[11px] text-[#788288] whitespace-nowrap">
                Salió
              </span>
              <span className="font-display text-lg sm:text-xl font-semibold tabular-nums text-[#832158] whitespace-nowrap">
                Bs. {kpis.expense.toLocaleString("es-BO")}
              </span>
            </div>
            <div className="h-7 w-px bg-[#13191B]/15 shrink-0" />
            <div className="shrink-0">
              <span className="block text-[11px] text-[#788288] whitespace-nowrap">
                Ganancia
              </span>
              <span className="font-display text-lg sm:text-xl font-semibold tabular-nums text-[#13191B] whitespace-nowrap">
                Bs. {kpis.net.toLocaleString("es-BO")}{" "}
                <span className="text-[11px] font-medium text-[#0D5C54]">
                  {kpis.marginPct}%
                </span>
              </span>
            </div>
            <div className="h-7 w-px bg-[#13191B]/15 shrink-0" />
            <div className="shrink-0">
              <span className="block text-[11px] text-[#788288] whitespace-nowrap">
                Por cobrar
              </span>
              <span className="font-display text-lg sm:text-xl font-semibold tabular-nums text-[#832158] whitespace-nowrap">
                Bs. {kpis.receivable.toLocaleString("es-BO")}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setFormType("ingreso");
              setFormCategory("DEV_ANTICIPO");
              setFormClientId("");
              setFormAmount("");
              setFormDate(todayIso);
              setFormDesc("");
              setModalOpen(true);
            }}
            className="px-4 py-2.5 bg-[#832158] text-white text-xs sm:text-sm font-medium btn-asymmetric hover:opacity-95 shadow-sm whitespace-nowrap shrink-0"
          >
            + Anotar ingreso o gasto
          </button>
        </div>
      </header>

      {/* =====================================================================
          AVISO DE COMPROBANTES QR PENDIENTES EN /clients
          ===================================================================== */}
      {initialData.pendingQrReceiptsCount > 0 && (
        <div className="mt-4 px-4 py-3 rounded-xl bg-[#832158]/8 border border-[#832158]/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="text-[#13191B]">
            Tienes{" "}
            <strong className="font-semibold text-[#832158] tabular-nums">
              {initialData.pendingQrReceiptsCount}{" "}
              {initialData.pendingQrReceiptsCount === 1
                ? "comprobante QR pendiente"
                : "comprobantes QR pendientes"}
            </strong>{" "}
            por verificar (Bs.{" "}
            <span className="tabular-nums font-medium">
              {initialData.pendingQrReceiptsBs.toLocaleString("es-BO")}
            </span>
            ).
          </span>
          <Link
            href="/clients"
            className="px-3 py-1.5 text-xs font-semibold bg-[#832158] text-white btn-asymmetric hover:opacity-95 shrink-0"
          >
            Revisar en Clientes →
          </Link>
        </div>
      )}

      {/* =====================================================================
          2 PESTAÑAS LIMPIAS
          ===================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#13191B]/15 mt-3 mb-5">
        <div className="flex flex-nowrap overflow-x-auto items-center gap-x-8 custom-scroll">
          <button
            type="button"
            onClick={() => setActiveTab("ledger")}
            className={`fin-tab-btn shrink-0 ${
              activeTab === "ledger" ? "is-active" : ""
            }`}
          >
            Caja y Movimientos
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("billing")}
            className={`fin-tab-btn shrink-0 ${
              activeTab === "billing" ? "is-active" : ""
            }`}
          >
            Quién me debe y Hosting
          </button>
        </div>
        {isRefreshing && (
          <span className="text-xs text-[#788288]">Actualizando...</span>
        )}
      </div>

      {/* =====================================================================
          PESTAÑA 1: CAJA Y MOVIMIENTOS
          ===================================================================== */}
      {activeTab === "ledger" && (
        <div className="space-y-4">
          {/* Gráfico compacto (colapsable) */}
          {showChart && (
            <ArchitectPanel rail="top" className="px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="font-display text-sm font-semibold text-[#13191B]">
                  Entradas frente a gastos (clic en un mes para filtrar)
                </span>
                <div className="flex items-center gap-4 text-[11px] text-[#4B555B]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-[#0D5C54]" /> Entró
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-sm bg-[#832158]" /> Salió
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3 sm:gap-5">
                {monthlyChart.rows.map((row) => {
                  const incPct = Math.round(
                    (row.income / monthlyChart.maxVal) * 100
                  );
                  const expPct = Math.round(
                    (row.expense / monthlyChart.maxVal) * 100
                  );
                  const isSelected = monthFilter === row.key;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => {
                        setMonthFilter(row.key);
                        setLedgerPage(1);
                      }}
                      className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? "bg-[#F8F9FA] border-[#832158]/45 shadow-sm"
                          : "bg-transparent border-transparent hover:bg-[#F8F9FA]/60 hover:border-[#13191B]/12"
                      }`}
                    >
                      <div className="h-20 flex items-end justify-center gap-2 border-b border-[#13191B]/10 pb-1">
                        <div className="flex flex-col items-center gap-0.5 w-8 sm:w-12 h-full justify-end">
                          <span className="text-[10px] font-display font-semibold tabular-nums text-[#0D5C54]">
                            {row.income.toLocaleString("es-BO")}
                          </span>
                          <div
                            className={`w-full rounded-t ${
                              isSelected ? "bg-[#0D5C54]" : "bg-[#0D5C54]/65"
                            }`}
                            style={{
                              height: `${row.income > 0 ? Math.max(10, incPct) : 4}%`,
                            }}
                          />
                        </div>
                        <div className="flex flex-col items-center gap-0.5 w-8 sm:w-12 h-full justify-end">
                          <span className="text-[10px] font-display font-semibold tabular-nums text-[#832158]">
                            {row.expense.toLocaleString("es-BO")}
                          </span>
                          <div
                            className={`w-full rounded-t ${
                              isSelected ? "bg-[#832158]" : "bg-[#832158]/60"
                            }`}
                            style={{
                              height: `${row.expense > 0 ? Math.max(10, expPct) : 4}%`,
                            }}
                          />
                        </div>
                      </div>
                      <div className="pt-1.5 flex flex-wrap items-center justify-center gap-x-2 text-[11px]">
                        <span
                          className={`font-semibold ${
                            isSelected ? "text-[#13191B]" : "text-[#4B555B]"
                          }`}
                        >
                          {row.label}
                        </span>
                        <span
                          className={`font-display font-semibold tabular-nums ${
                            row.net >= 0 ? "text-[#0D5C54]" : "text-[#832158]"
                          }`}
                        >
                          {row.net >= 0 ? "+" : ""}Bs.{" "}
                          {row.net.toLocaleString("es-BO")}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </ArchitectPanel>
          )}

          {/* Barra de herramientas en 1 fila + Tabla compacta paginada */}
          <ArchitectPanel rail="left" className="p-5 space-y-3">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 pb-3 border-b border-[#13191B]/12">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "todos", label: "Todos" },
                    { key: "ingreso", label: "Ingresos" },
                    { key: "gasto", label: "Gastos" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setTypeFilter(opt.key);
                      setLedgerPage(1);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      typeFilter === opt.key
                        ? "bg-[#13191B] text-white border-[#13191B]"
                        : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14 hover:border-[#13191B]/35"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setShowChart((v) => !v)}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg border border-[#13191B]/14 bg-[#F8F9FA] text-[#4B555B] hover:text-[#13191B]"
                >
                  {showChart ? "Ocultar gráfico" : "Mostrar gráfico"}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => {
                    setLedgerSearch(e.target.value);
                    setLedgerPage(1);
                  }}
                  placeholder="Buscar concepto o cliente..."
                  className="px-3 py-1.5 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B] placeholder:text-[#788288] w-full sm:w-52 focus:outline-none focus:border-[#832158]"
                />
                <select
                  value={monthFilter}
                  onChange={(e) => {
                    setMonthFilter(e.target.value);
                    setLedgerPage(1);
                  }}
                  className="px-2.5 py-1.5 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B]"
                >
                  <option value="todos">Todos los meses</option>
                  {monthOptions.map((m) => (
                    <option key={m.value} value={m.value}>
                      {m.label}
                    </option>
                  ))}
                </select>
                <select
                  value={clientFilter}
                  onChange={(e) => {
                    setClientFilter(e.target.value);
                    setLedgerPage(1);
                  }}
                  className="px-2.5 py-1.5 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B]"
                >
                  <option value="Todos">Todos los clientes</option>
                  {clientFilterNames.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                  <option value="Gasto interno">Gasto interno</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#13191B]/12 text-[11px] font-semibold text-[#788288]">
                    <th className="py-2 pr-3 font-semibold">Fecha</th>
                    <th className="py-2 pr-3 font-semibold">Concepto</th>
                    <th className="py-2 pr-3 font-semibold">Cliente</th>
                    <th className="py-2 pr-3 font-semibold">Tipo</th>
                    <th className="py-2 pr-3 font-semibold">Medio</th>
                    <th className="py-2 text-right font-semibold">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#13191B]/8">
                  {pagedMovements.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-7 text-center text-[#788288]"
                      >
                        Sin movimientos registrados para estos filtros.
                      </td>
                    </tr>
                  ) : (
                    pagedMovements.map((mov) => (
                      <tr
                        key={mov.id}
                        className="h-12 hover:bg-[#F8F9FA]/80 transition-colors"
                      >
                        <td className="pr-3 text-[11px] tabular-nums text-[#4B555B] whitespace-nowrap">
                          {mov.date}
                        </td>
                        <td className="pr-3 font-medium text-[#13191B]">
                          {mov.description}
                        </td>
                        <td className="pr-3 text-[#4B555B] whitespace-nowrap">
                          {mov.client || "Gasto interno"}
                        </td>
                        <td className="pr-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-medium border ${
                              mov.type === "ingreso"
                                ? "bg-[#0D5C54]/10 border-[#0D5C54]/20 text-[#0D5C54]"
                                : "bg-[#832158]/8 border-[#832158]/20 text-[#832158]"
                            }`}
                          >
                            {CATEGORY_LABELS[mov.category] ??
                              "Movimiento financiero"}
                          </span>
                        </td>
                        <td className="pr-3 text-[#4B555B] whitespace-nowrap">
                          {mov.method}
                        </td>
                        <td
                          className={`text-right font-display text-sm font-semibold tabular-nums whitespace-nowrap ${
                            mov.type === "ingreso"
                              ? "text-[#0D5C54]"
                              : "text-[#832158]"
                          }`}
                        >
                          {mov.type === "ingreso" ? "+" : "-"} Bs.{" "}
                          {mov.amountBs.toLocaleString("es-BO")}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Paginación limpia */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#13191B]/10 text-xs text-[#4B555B]">
              <span className="tabular-nums">
                Mostrando{" "}
                {filteredMovements.length === 0
                  ? 0
                  : (safeLedgerPage - 1) * PAGE_SIZE + 1}
                –
                {Math.min(
                  safeLedgerPage * PAGE_SIZE,
                  filteredMovements.length
                )}{" "}
                de {filteredMovements.length}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeLedgerPage <= 1}
                  onClick={() => setLedgerPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-md border border-[#13191B]/16 bg-[#F8F9FA] disabled:opacity-40"
                >
                  Anterior
                </button>
                <span className="px-2 tabular-nums">
                  {safeLedgerPage} de {ledgerTotalPages}
                </span>
                <button
                  type="button"
                  disabled={safeLedgerPage >= ledgerTotalPages}
                  onClick={() =>
                    setLedgerPage((p) => Math.min(ledgerTotalPages, p + 1))
                  }
                  className="px-2.5 py-1 rounded-md border border-[#13191B]/16 bg-[#F8F9FA] disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            </div>
          </ArchitectPanel>
        </div>
      )}

      {/* =====================================================================
          PESTAÑA 2: QUIÉN ME DEBE Y HOSTING (TABLAS DENSAS ESCALABLES)
          ===================================================================== */}
      {activeTab === "billing" && (
        <div className="space-y-4">
          <ArchitectPanel rail="left" className="p-5 space-y-3">
            {/* Sub-vista + Buscador global + Filtro estado en 1 fila */}
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pb-3 border-b border-[#13191B]/12">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setBillingSubView("saldos");
                    setBillingPage(1);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    billingSubView === "saldos"
                      ? "bg-[#13191B] text-white border-[#13191B]"
                      : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14 hover:border-[#13191B]/35"
                  }`}
                >
                  Saldos de desarrollo ({pendingBalancesCount} con deuda)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBillingSubView("hosting");
                    setBillingPage(1);
                  }}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg border transition-colors ${
                    billingSubView === "hosting"
                      ? "bg-[#13191B] text-white border-[#13191B]"
                      : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14 hover:border-[#13191B]/35"
                  }`}
                >
                  Mensualidades de hosting ({urgentHostingsCount} por cobrar)
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={billingSearch}
                  onChange={(e) => {
                    setBillingSearch(e.target.value);
                    setBillingPage(1);
                  }}
                  placeholder="Buscar cliente, ciudad o plan..."
                  className="px-3 py-1.5 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B] placeholder:text-[#788288] w-full sm:w-52 focus:outline-none focus:border-[#832158]"
                />
                <div className="flex items-center gap-1">
                  {(
                    ["Todos", "Urgentes", "Al día"] as BillingStatusFilter[]
                  ).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setBillingStatusFilter(st);
                        setBillingPage(1);
                      }}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border ${
                        billingStatusFilter === st
                          ? "bg-[#832158] text-white border-[#832158]"
                          : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Tabla compacta: Saldos de Desarrollo */}
            {billingSubView === "saldos" && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#13191B]/12 text-[11px] font-semibold text-[#788288]">
                      <th className="py-2 pr-3 font-semibold">
                        Cliente y proyecto
                      </th>
                      <th className="py-2 pr-3 font-semibold">
                        Avance de pago
                      </th>
                      <th className="py-2 pr-3 text-right font-semibold">
                        Pagado
                      </th>
                      <th className="py-2 pr-3 text-right font-semibold">
                        Falta por cobrar
                      </th>
                      <th className="py-2 pr-3 font-semibold">Estado</th>
                      <th className="py-2 text-right font-semibold">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#13191B]/8">
                    {pagedBalances.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-7 text-center text-[#788288]"
                        >
                          Sin clientes con proyectos presupuestados para este
                          filtro.
                        </td>
                      </tr>
                    ) : (
                      pagedBalances.map((item) => {
                        const remaining = Math.max(
                          0,
                          item.totalBs - item.paidBs
                        );
                        const pct =
                          item.totalBs > 0
                            ? Math.min(
                                100,
                                Math.round((item.paidBs / item.totalBs) * 100)
                              )
                            : 100;
                        return (
                          <tr
                            key={item.id}
                            className="h-12 hover:bg-[#F8F9FA]/80 transition-colors"
                          >
                            <td className="pr-3">
                              <div className="font-semibold text-[#13191B]">
                                {item.client}
                              </div>
                              <div className="text-[11px] text-[#788288] truncate max-w-[260px]">
                                {item.project} · {item.city}
                              </div>
                            </td>
                            <td className="pr-3 w-40">
                              <div className="flex items-center gap-2">
                                <div className="h-1.5 flex-1 rounded-full bg-[#13191B]/10 overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-[#0D5C54]"
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="text-[11px] tabular-nums text-[#4B555B] w-8 text-right">
                                  {pct}%
                                </span>
                              </div>
                            </td>
                            <td className="pr-3 text-right font-display tabular-nums text-[#4B555B] whitespace-nowrap">
                              Bs. {item.paidBs.toLocaleString("es-BO")}
                            </td>
                            <td
                              className={`pr-3 text-right font-display text-sm font-semibold tabular-nums whitespace-nowrap ${
                                remaining > 0
                                  ? "text-[#832158]"
                                  : "text-[#0D5C54]"
                              }`}
                            >
                              {remaining > 0
                                ? `Bs. ${remaining.toLocaleString("es-BO")}`
                                : "Bs. 0"}
                            </td>
                            <td className="pr-3 whitespace-nowrap">
                              {remaining > 0 ? (
                                <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#832158]/10 text-[#832158]">
                                  Con saldo
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded text-[11px] font-medium bg-[#0D5C54]/10 text-[#0D5C54]">
                                  Al día
                                </span>
                              )}
                            </td>
                            <td className="text-right whitespace-nowrap">
                              {remaining > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => openAbonoModal(item)}
                                  className="px-2.5 py-1 text-[11px] font-semibold bg-[#832158] text-white rounded-md hover:opacity-90"
                                >
                                  Registrar abono
                                </button>
                              ) : (
                                <span className="text-[11px] text-[#788288]">
                                  Liquidado
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Tabla compacta: Mensualidades de Hosting */}
            {billingSubView === "hosting" && (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#13191B]/12 text-[11px] font-semibold text-[#788288]">
                      <th className="py-2 pr-3 font-semibold">Cliente</th>
                      <th className="py-2 pr-3 font-semibold">Plan</th>
                      <th className="py-2 pr-3 text-right font-semibold">
                        Tarifa mensual
                      </th>
                      <th className="py-2 pr-3 font-semibold">Próximo cobro</th>
                      <th className="py-2 pr-3 font-semibold">Estado</th>
                      <th className="py-2 text-right font-semibold">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#13191B]/8">
                    {pagedHostings.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-7 text-center text-[#788288]"
                        >
                          Sin suscripciones de hosting activas para este filtro.
                        </td>
                      </tr>
                    ) : (
                      pagedHostings.map((sub) => (
                        <tr
                          key={sub.id}
                          className="h-12 hover:bg-[#F8F9FA]/80 transition-colors"
                        >
                          <td className="pr-3 font-semibold text-[#13191B] whitespace-nowrap">
                            {sub.client}
                          </td>
                          <td className="pr-3 text-[#4B555B] whitespace-nowrap">
                            {sub.planLabel} · {sub.city}
                          </td>
                          <td className="pr-3 text-right font-display text-sm font-semibold tabular-nums text-[#166088] whitespace-nowrap">
                            {sub.feeBs > 0
                              ? `Bs. ${sub.feeBs.toLocaleString("es-BO")}`
                              : "—"}
                          </td>
                          <td className="pr-3 text-[11px] tabular-nums text-[#4B555B] whitespace-nowrap">
                            {sub.nextDueLabel}
                          </td>
                          <td className="pr-3 whitespace-nowrap">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                sub.status === "Vencido"
                                  ? "bg-[#832158]/12 text-[#832158]"
                                  : sub.status === "Próximo"
                                    ? "bg-[#166088]/12 text-[#166088]"
                                    : "bg-[#0D5C54]/12 text-[#0D5C54]"
                              }`}
                            >
                              {sub.status}
                            </span>
                          </td>
                          <td className="text-right whitespace-nowrap">
                            {sub.status !== "Cobrado" && sub.feeBs > 0 ? (
                              <button
                                type="button"
                                disabled={payingHostingId === sub.id}
                                onClick={() => handleMarkHostingPaid(sub)}
                                className="px-2.5 py-1 text-[11px] font-semibold bg-[#0D5C54] text-white rounded-md hover:opacity-90 disabled:opacity-50"
                              >
                                {payingHostingId === sub.id
                                  ? "Registrando..."
                                  : "Marcar cobrado"}
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#788288]">
                                Al día
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Paginación limpia */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#13191B]/10 text-xs text-[#4B555B]">
              <span className="tabular-nums">
                Mostrando{" "}
                {activeBillingCount === 0
                  ? 0
                  : (safeBillingPage - 1) * PAGE_SIZE + 1}
                –{Math.min(safeBillingPage * PAGE_SIZE, activeBillingCount)} de{" "}
                {activeBillingCount}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeBillingPage <= 1}
                  onClick={() => setBillingPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded-md border border-[#13191B]/16 bg-[#F8F9FA] disabled:opacity-40"
                >
                  Anterior
                </button>
                <span className="px-2 tabular-nums">
                  {safeBillingPage} de {billingTotalPages}
                </span>
                <button
                  type="button"
                  disabled={safeBillingPage >= billingTotalPages}
                  onClick={() =>
                    setBillingPage((p) => Math.min(billingTotalPages, p + 1))
                  }
                  className="px-2.5 py-1 rounded-md border border-[#13191B]/16 bg-[#F8F9FA] disabled:opacity-40"
                >
                  Siguiente
                </button>
              </div>
            </div>
          </ArchitectPanel>

          {/* Historial de cobranza colapsable */}
          <ArchitectPanel className="overflow-hidden">
            <button
              type="button"
              onClick={() => setShowCollectionLog((v) => !v)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-xs font-semibold text-[#13191B] hover:bg-[#F8F9FA]/60 transition-colors"
            >
              <span>Ver últimos avisos y cobros ({collectionLogs.length})</span>
              <span className="text-[#788288]">
                {showCollectionLog ? "Ocultar ▲" : "Desplegar ▼"}
              </span>
            </button>
            {showCollectionLog && (
              <div className="px-5 pb-4 pt-2 border-t border-[#13191B]/10 divide-y divide-[#13191B]/8">
                {collectionLogs.length === 0 ? (
                  <p className="py-4 text-xs text-[#788288]">
                    Aún no hay avisos o cobros automatizados registrados.
                  </p>
                ) : (
                  collectionLogs.map((log) => (
                    <div
                      key={log.id}
                      className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#13191B]">
                          {log.action} · {log.client}:
                        </span>{" "}
                        <span className="text-[#4B555B]">{log.detail}</span>
                      </div>
                      <span className="text-[11px] tabular-nums text-[#788288]">
                        {log.timestamp}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </ArchitectPanel>
        </div>
      )}

      {/* =====================================================================
          MODAL: + ANOTAR INGRESO O GASTO
          ===================================================================== */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/45 backdrop-blur-sm">
          <form
            onSubmit={handleSaveMovement}
            className="bg-[#F2F4F5] border border-[#13191B]/20 btn-asymmetric max-w-lg w-full p-6 shadow-2xl space-y-4"
          >
            <div>
              <h3 className="font-display text-xl font-semibold text-[#13191B]">
                Anotar ingreso o gasto
              </h3>
              <p className="text-xs text-[#4B555B]">
                Guarda el movimiento en Supabase y actualiza automáticamente caja
                y saldos pendientes.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  setFormType("ingreso");
                  setFormCategory("DEV_ANTICIPO");
                }}
                className={`py-2.5 text-sm font-semibold rounded-xl border transition-colors ${
                  formType === "ingreso"
                    ? "bg-[#0D5C54] text-white border-[#0D5C54]"
                    : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/16"
                }`}
              >
                Me pagaron (+)
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormType("gasto");
                  setFormCategory("VPS_INFRA");
                  setFormClientId("");
                }}
                className={`py-2.5 text-sm font-semibold rounded-xl border transition-colors ${
                  formType === "gasto"
                    ? "bg-[#832158] text-white border-[#832158]"
                    : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/16"
                }`}
              >
                Gasté (−)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label
                  htmlFor="financeFormCategory"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  ¿De qué fue?
                </label>
                <select
                  id="financeFormCategory"
                  value={formCategory}
                  onChange={(e) =>
                    setFormCategory(e.target.value as MovementCategory)
                  }
                  className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
                >
                  {(formType === "ingreso"
                    ? INCOME_CATEGORIES
                    : EXPENSE_CATEGORIES
                  ).map((k) => (
                    <option key={k} value={k}>
                      {CATEGORY_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="financeFormClient"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Cliente (opcional)
                </label>
                <select
                  id="financeFormClient"
                  value={formClientId}
                  onChange={(e) => setFormClientId(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
                >
                  <option value="">Sin cliente asociado (interno)</option>
                  {clientOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="financeFormAmount"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Monto (Bs.)
                </label>
                <input
                  id="financeFormAmount"
                  required
                  type="number"
                  min={0.01}
                  step="0.01"
                  value={formAmount}
                  onChange={(e) => setFormAmount(e.target.value)}
                  placeholder="Ej. 500"
                  className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="financeFormMethod"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Medio de pago
                </label>
                <select
                  id="financeFormMethod"
                  value={formMethod}
                  onChange={(e) =>
                    setFormMethod(e.target.value as PaymentMethod)
                  }
                  className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
                >
                  <option value="QR">QR</option>
                  <option value="Transferencia">Transferencia</option>
                  <option value="Efectivo">Efectivo</option>
                  <option value="Tarjeta">Tarjeta</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="financeFormDate"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Fecha
                </label>
                <input
                  id="financeFormDate"
                  required
                  type="date"
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="financeFormDesc"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Nota breve
                </label>
                <input
                  id="financeFormDesc"
                  required
                  type="text"
                  value={formDesc}
                  onChange={(e) => setFormDesc(e.target.value)}
                  placeholder="Ej. Abono final de desarrollo"
                  className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-[#13191B]/10">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#4B555B]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric hover:opacity-95 disabled:opacity-50"
              >
                {isSubmitting ? "Guardando..." : "Guardar movimiento"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
