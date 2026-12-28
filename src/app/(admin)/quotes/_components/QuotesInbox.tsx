"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  ChevronRight,
  Download,
  FileText,
  Inbox,
  Mail,
  MessageSquare,
  Phone,
  Search,
  User,
  X,
} from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { ToastBanner } from "@/core/ui/molecules/ToastBanner";
import { printProposalPdf } from "@/lib/publicQuotePdf";
import {
  buildWhatsAppUrl,
  PUBLIC_QUOTE_STATUSES,
  type PublicQuoteRecord,
  type PublicQuoteStatus,
} from "@/lib/publicQuotesTypes";
import { openPublicQuoteInQuoterAction } from "../actions";

interface QuotesInboxProps {
  initialQuotes: PublicQuoteRecord[];
  initialUnreadCount: number;
  tableMissing: boolean;
  embedded?: boolean;
  onUnreadCountChange?: (count: number) => void;
  onNotify?: (message: string) => void;
}

type QuoteFilterPill =
  | "TODAS"
  | "NUEVA"
  | "CONTACTADA"
  | "CONVERTIDA"
  | "DESCARTADA";

const FILTER_PILLS: readonly { key: QuoteFilterPill; label: string }[] = [
  { key: "TODAS", label: "Todas" },
  { key: "NUEVA", label: "Nuevas" },
  { key: "CONTACTADA", label: "Contactadas" },
  { key: "CONVERTIDA", label: "Convertidas" },
  { key: "DESCARTADA", label: "Descartadas" },
];

const STATUS_META: Record<
  PublicQuoteStatus,
  { label: string; className: string }
> = {
  NUEVA: {
    label: "Nueva",
    className: "bg-[#832158]/10 text-[#832158] border-[#832158]/28",
  },
  REVISADA: {
    label: "Revisada",
    className: "bg-[#1B4D6E]/10 text-[#1B4D6E] border-[#1B4D6E]/25",
  },
  CONTACTADA: {
    label: "Contactada",
    className: "bg-[#1E6F5C]/10 text-[#1E6F5C] border-[#1E6F5C]/25",
  },
  CONVERTIDA: {
    label: "Convertida",
    className: "bg-[#1E6F5C] text-white border-[#1E6F5C]",
  },
  DESCARTADA: {
    label: "Descartada",
    className: "bg-[#13191B]/6 text-[#4B555B] border-[#13191B]/16",
  },
};

function formatDateLabel(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

function formatPackageLabel(pkg: PublicQuoteRecord["selected_package"]): string {
  if (pkg === "BASICA") return "Básica";
  if (pkg === "COMPLETA") return "Completa";
  return "Recomendada";
}

function broadcastUnreadCount(count: number) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("moopcode:quotes-updated", {
      detail: { unreadCount: count },
    })
  );
}

export function QuotesInbox({
  initialQuotes,
  initialUnreadCount,
  tableMissing,
  embedded = false,
  onUnreadCountChange,
  onNotify,
}: QuotesInboxProps) {
  const router = useRouter();
  const [quotes, setQuotes] = useState<PublicQuoteRecord[]>(initialQuotes);
  const [unreadCount, setUnreadCount] = useState<number>(initialUnreadCount);
  const [filter, setFilter] = useState<QuoteFilterPill>("TODAS");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  const notify = (msg: string) => {
    if (onNotify) {
      onNotify(msg);
      return;
    }
    setToastMsg(msg);
    setToastVisible(true);
  };

  const syncUnread = (nextCount: number) => {
    setUnreadCount(nextCount);
    onUnreadCountChange?.(nextCount);
    broadcastUnreadCount(nextCount);
  };

  const selectedQuote = useMemo(
    () => quotes.find((q) => q.id === selectedQuoteId) ?? null,
    [quotes, selectedQuoteId]
  );

  // Cerrar drawer con Escape y bloquear scroll de fondo
  useEffect(() => {
    if (!selectedQuoteId) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedQuoteId(null);
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedQuoteId]);

  const filterCounts = useMemo(() => {
    const counts: Record<QuoteFilterPill, number> = {
      TODAS: quotes.length,
      NUEVA: 0,
      CONTACTADA: 0,
      CONVERTIDA: 0,
      DESCARTADA: 0,
    };
    for (const q of quotes) {
      if (q.status === "NUEVA") counts.NUEVA += 1;
      else if (q.status === "CONTACTADA") counts.CONTACTADA += 1;
      else if (q.status === "CONVERTIDA") counts.CONVERTIDA += 1;
      else if (q.status === "DESCARTADA") counts.DESCARTADA += 1;
    }
    return counts;
  }, [quotes]);

  const filteredQuotes = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return quotes.filter((q) => {
      if (filter !== "TODAS" && q.status !== filter) return false;
      if (!term) return true;
      return (
        q.company_name.toLowerCase().includes(term) ||
        q.contact_name.toLowerCase().includes(term) ||
        q.proposal_code.toLowerCase().includes(term) ||
        q.phone.toLowerCase().includes(term) ||
        q.quote_data.projectTitle.toLowerCase().includes(term)
      );
    });
  }, [quotes, filter, searchQuery]);

  const handleStatusChange = async (
    quote: PublicQuoteRecord,
    nextStatus: PublicQuoteStatus
  ) => {
    if (quote.status === nextStatus || updatingId) return;
    setUpdatingId(quote.id);

    const prevQuotes = quotes;
    const prevUnread = unreadCount;

    const updatedLocal = quotes.map((q) =>
      q.id === quote.id ? { ...q, status: nextStatus } : q
    );
    setQuotes(updatedLocal);
    syncUnread(updatedLocal.filter((q) => q.status === "NUEVA").length);

    try {
      const response = await fetch(`/api/admin/quotes/${quote.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const payload = (await response.json()) as {
        ok?: boolean;
        error?: string;
        quote?: PublicQuoteRecord;
      };
      if (!response.ok || !payload.ok || !payload.quote) {
        setQuotes(prevQuotes);
        syncUnread(prevUnread);
        notify(payload.error || "No se pudo actualizar el estado.");
        return;
      }

      const synced = quotes.map((q) =>
        q.id === quote.id ? payload.quote! : q
      );
      setQuotes(synced);
      syncUnread(synced.filter((q) => q.status === "NUEVA").length);
      notify(`Estado actualizado a ${STATUS_META[nextStatus].label}`);
    } catch {
      setQuotes(prevQuotes);
      syncUnread(prevUnread);
      notify("Error de conexión al actualizar el estado.");
    } finally {
      setUpdatingId(null);
    }
  };

  const handleOpenInQuoter = async (quote: PublicQuoteRecord) => {
    if (openingId) return;
    setOpeningId(quote.id);
    try {
      const res = await openPublicQuoteInQuoterAction(quote.id);
      if (!res.success) {
        notify(res.error);
        return;
      }
      if (quote.status === "NUEVA") {
        const updatedLocal = quotes.map((q) =>
          q.id === quote.id
            ? { ...q, status: "REVISADA" as PublicQuoteStatus }
            : q
        );
        setQuotes(updatedLocal);
      }
      syncUnread(res.data.unreadCount);
      setSelectedQuoteId(null);
      router.push(`/quoter?quoteId=${res.data.quoteId}`);
    } finally {
      setOpeningId(null);
    }
  };

  const content = (
    <div className="space-y-5">
      {tableMissing && (
        <ArchitectPanel rail="left" className="p-5 border-[#832158]/30">
          <p className="text-sm font-semibold text-[#832158]">
            Tabla public_quotes pendiente de creación
          </p>
          <p className="text-xs text-[#4B555B] mt-1">
            Ejecuta la migración{" "}
            <code className="px-1.5 py-0.5 rounded bg-[#13191B]/8">
              supabase/migrations/202612280001_public_quotes.sql
            </code>{" "}
            en el SQL Editor de Supabase para habilitar las cotizaciones recibidas.
          </p>
        </ArchitectPanel>
      )}

      {/* Toolbar compacta: buscador + filtros en pills */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative w-full lg:max-w-xs shrink-0 order-2 lg:order-1">
          <Search
            className="h-4 w-4 text-[#788288] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.75}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar empresa o contacto..."
            aria-label="Buscar cotización por empresa o contacto"
            className="w-full min-h-[44px] pl-10 pr-3.5 py-2 text-sm bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/14 rounded-xl focus:outline-none focus:border-[#832158]"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filtrar cotizaciones por estado"
          className="flex items-center gap-2 overflow-x-auto pb-1 lg:pb-0 custom-scroll order-1 lg:order-2"
        >
          {FILTER_PILLS.map((pill) => {
            const isActive = filter === pill.key;
            const isNewPill = pill.key === "NUEVA";
            return (
              <button
                key={pill.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setFilter(pill.key)}
                className={`shrink-0 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold rounded-full border transition-colors tabular-nums inline-flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? isNewPill
                      ? "bg-[#832158] text-white border-[#832158]"
                      : "bg-[#F2F4F5] text-[#13191B] border-[#13191B]/38"
                    : "bg-[#E6E8E9]/70 text-[#4B555B] border-[#13191B]/12 hover:bg-[#F2F4F5] hover:text-[#13191B]"
                }`}
              >
                <span>{pill.label}</span>
                <span
                  className={`px-1.5 py-0.5 text-[10px] rounded-full leading-none ${
                    isActive && isNewPill
                      ? "bg-white/22 text-white"
                      : isNewPill && filterCounts.NUEVA > 0
                      ? "bg-[#832158]/12 text-[#832158]"
                      : "bg-[#13191B]/8 text-[#4B555B]"
                  }`}
                >
                  {filterCounts[pill.key]}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Lista de tarjetas con jerarquía editorial clara */}
      {filteredQuotes.length === 0 ? (
        <ArchitectPanel rail="top" className="p-10 sm:p-12 text-center space-y-3">
          <div className="mx-auto h-12 w-12 rounded-[18px_4px_18px_4px] bg-[#E6E8E9] border border-[#13191B]/12 flex items-center justify-center text-[#832158]">
            <Inbox className="h-5 w-5" strokeWidth={1.65} />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#13191B]">
              {searchQuery.trim()
                ? "No encontramos coincidencias"
                : filter === "NUEVA" || filter === "TODAS"
                ? "Aún no hay cotizaciones nuevas"
                : `Sin cotizaciones en estado ${
                    FILTER_PILLS.find((p) => p.key === filter)?.label ?? ""
                  }`}
            </h2>
            <p className="text-xs sm:text-sm text-[#4B555B] max-w-md mx-auto">
              {searchQuery.trim()
                ? "Prueba con otro nombre de empresa, contacto o código de propuesta."
                : "Cuando un cliente envíe su cotización desde la web pública, aparecerá aquí lista para revisar."}
            </p>
          </div>
          {(searchQuery.trim() || filter !== "TODAS") && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setFilter("TODAS");
                }}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/18 btn-asymmetric hover:border-[#832158] hover:text-[#832158] cursor-pointer"
              >
                Ver todas las cotizaciones
              </button>
            </div>
          )}
        </ArchitectPanel>
      ) : (
        <div className="space-y-3">
          {filteredQuotes.map((q) => {
            const isNew = q.status === "NUEVA";
            const statusMeta = STATUS_META[q.status];
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => setSelectedQuoteId(q.id)}
                className="block w-full text-left group focus:outline-none focus-visible:ring-2 focus-visible:ring-[#832158] rounded-[26px_6px_26px_6px] cursor-pointer"
              >
                <ArchitectPanel
                  rail="left"
                  className={`p-5 sm:px-6 sm:py-5 transition-all group-hover:border-[#832158]/45 ${
                    isNew
                      ? "border-l-[#832158] bg-[#F8F9FA]/96"
                      : "bg-[#F2F4F5]/92"
                  }`}
                >
                  {/* Fila discreta superior: código y fecha */}
                  <div className="flex items-center justify-between gap-3 mb-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#788288] tabular-nums">
                      <span className="font-semibold text-[#4B555B]">
                        {q.proposal_code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateLabel(q.created_at)}</span>
                    </div>

                    <span
                      className={`shrink-0 px-2.5 py-0.5 text-[11px] font-semibold rounded-full border ${statusMeta.className}`}
                    >
                      {statusMeta.label}
                    </span>
                  </div>

                  {/* Cuerpo principal: izquierda empresa/contacto, derecha paquete/total */}
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <h3 className="font-display text-lg sm:text-xl font-semibold text-[#13191B] leading-snug truncate group-hover:text-[#832158] transition-colors">
                        {q.company_name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-[#4B555B]">
                        <span className="inline-flex items-center gap-1.5 min-w-0">
                          <User
                            className="h-3.5 w-3.5 text-[#788288] shrink-0"
                            strokeWidth={1.75}
                          />
                          <span className="truncate">{q.contact_name}</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5 tabular-nums whitespace-nowrap">
                          <Phone
                            className="h-3.5 w-3.5 text-[#788288] shrink-0"
                            strokeWidth={1.75}
                          />
                          {q.phone}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-end sm:items-center justify-between sm:justify-end gap-5 pt-3 sm:pt-0 border-t sm:border-t-0 border-[#13191B]/10 shrink-0">
                      <div className="sm:text-right">
                        <span className="block text-xs text-[#788288]">
                          {formatPackageLabel(q.selected_package)}
                        </span>
                        <span className="font-display text-xl sm:text-2xl font-bold text-[#13191B] tabular-nums">
                          {Number(q.total_bs ?? 0).toLocaleString("es-BO")} Bs.
                        </span>
                      </div>

                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#E6E8E9] border border-[#13191B]/12 text-[#4B555B] group-hover:border-[#832158]/40 group-hover:text-[#832158] transition-colors">
                        <ChevronRight className="h-4 w-4" strokeWidth={1.9} />
                      </span>
                    </div>
                  </div>
                </ArchitectPanel>
              </button>
            );
          })}
        </div>
      )}

      {/* Drawer lateral derecho */}
      {selectedQuote &&
        (() => {
          const q = selectedQuote;
          const statusMeta = STATUS_META[q.status];
          const isUpdating = updatingId === q.id;
          const isOpening = openingId === q.id;
          const waText = `Hola ${q.contact_name}, gracias por enviarnos la cotización ${q.proposal_code} de ${q.company_name}. Soy de MoopCode y te escribo para confirmar los detalles de "${q.quote_data.projectTitle}".`;
          const orderedModules = [
            ...q.quote_data.modules.filter((m) => m.priority === "Indispensable"),
            ...q.quote_data.modules.filter((m) => m.priority === "Opcional"),
          ];

          return (
            <div
              className="fixed inset-0 z-[70] flex justify-end"
              role="dialog"
              aria-modal="true"
              aria-labelledby="quote-drawer-title"
            >
              <div
                onClick={() => setSelectedQuoteId(null)}
                className="fixed inset-0 bg-[#13191B]/28 backdrop-blur-[2px]"
              />

              <aside className="relative z-10 w-full sm:max-w-[620px] h-full bg-[#F2F4F5] border-l border-[#13191B]/14 shadow-2xl flex flex-col">
                {/* Encabezado limpio con empresa, selector de estado y cerrar */}
                <div className="shrink-0 px-5 sm:px-6 py-4 bg-[#F8F9FA] border-b border-[#13191B]/12 space-y-3">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs text-[#788288] tabular-nums mb-1">
                        {q.proposal_code} · {formatDateLabel(q.created_at)}
                      </div>
                      <h2
                        id="quote-drawer-title"
                        className="font-display text-xl sm:text-2xl font-semibold text-[#13191B] truncate"
                      >
                        {q.company_name}
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() => setSelectedQuoteId(null)}
                      aria-label="Cerrar detalle de cotización"
                      className="shrink-0 h-11 w-11 rounded-full bg-[#E6E8E9] border border-[#13191B]/12 text-[#13191B] flex items-center justify-center hover:border-[#832158] hover:text-[#832158] transition-colors cursor-pointer"
                    >
                      <X className="h-4 w-4" strokeWidth={1.85} />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-2.5">
                      <label
                        htmlFor="drawer-quote-status"
                        className="text-xs font-medium text-[#4B555B]"
                      >
                        Estado:
                      </label>
                      <select
                        id="drawer-quote-status"
                        value={q.status}
                        disabled={isUpdating}
                        onChange={(e) =>
                          void handleStatusChange(
                            q,
                            e.target.value as PublicQuoteStatus
                          )
                        }
                        className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-full border focus:outline-none cursor-pointer disabled:opacity-50 ${statusMeta.className}`}
                      >
                        {PUBLIC_QUOTE_STATUSES.map((st) => (
                          <option
                            key={st}
                            value={st}
                            className="bg-white text-[#13191B]"
                          >
                            {STATUS_META[st].label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="text-right">
                      <span className="text-[11px] text-[#788288] mr-2">
                        {formatPackageLabel(q.selected_package)}
                      </span>
                      <span className="font-display text-lg font-bold text-[#13191B] tabular-nums">
                        {Number(q.total_bs ?? 0).toLocaleString("es-BO")} Bs.
                      </span>
                    </div>
                  </div>
                </div>

                {/* Cuerpo desplazable */}
                <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-6 py-5 space-y-6 custom-scroll">
                  {/* Resumen de contacto */}
                  <section className="space-y-2.5">
                    <h3 className="font-display text-sm font-semibold text-[#13191B]">
                      Resumen de contacto
                    </h3>
                    <div className="p-4 rounded-[20px_6px_20px_6px] bg-[#F8F9FA] border border-[#13191B]/12 divide-y divide-[#13191B]/8 text-sm">
                      <div className="py-2 first:pt-0 flex items-center justify-between gap-3">
                        <span className="text-xs text-[#788288] inline-flex items-center gap-1.5">
                          <User className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Nombre
                        </span>
                        <span className="font-medium text-[#13191B] text-right">
                          {q.contact_name}
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <span className="text-xs text-[#788288] inline-flex items-center gap-1.5">
                          <Phone className="h-3.5 w-3.5" strokeWidth={1.75} />
                          WhatsApp
                        </span>
                        <span className="font-medium text-[#13191B] tabular-nums">
                          {q.phone}
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <span className="text-xs text-[#788288] inline-flex items-center gap-1.5">
                          <Mail className="h-3.5 w-3.5" strokeWidth={1.75} />
                          Correo
                        </span>
                        <span className="text-xs sm:text-sm text-[#4B555B] text-right break-all">
                          {q.email || "No indicado"}
                        </span>
                      </div>
                      <div className="pt-2.5 pb-0.5 space-y-1">
                        <span className="text-xs text-[#788288] block">
                          Notas del cliente
                        </span>
                        <p className="text-xs sm:text-sm text-[#13191B] leading-relaxed whitespace-pre-wrap">
                          {q.notes || "Sin notas adicionales."}
                        </p>
                      </div>
                    </div>
                  </section>

                  {/* Desglose de módulos y precios */}
                  <section className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-sm font-semibold text-[#13191B]">
                        Módulos y precios
                      </h3>
                      <span className="text-xs text-[#788288] tabular-nums">
                        {orderedModules.length}{" "}
                        {orderedModules.length === 1 ? "módulo" : "módulos"}
                      </span>
                    </div>

                    <div className="divide-y divide-[#13191B]/10 rounded-[20px_6px_20px_6px] bg-[#F8F9FA] border border-[#13191B]/12 overflow-hidden">
                      {orderedModules.map((mod, idx) => {
                        const isOptional = mod.priority === "Opcional";
                        const cleanName = mod.name.replace(/^\d+\.\s*/, "");
                        return (
                          <div
                            key={mod.id || `${cleanName}-${idx}`}
                            className="p-4 flex items-start justify-between gap-4"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-semibold text-[#13191B]">
                                  {idx + 1}. {cleanName}
                                </span>
                                <span
                                  className={`px-2 py-0.5 text-[10px] font-semibold rounded-full ${
                                    isOptional
                                      ? "bg-[#1B4D6E]/10 text-[#1B4D6E]"
                                      : "bg-[#1E6F5C]/10 text-[#1E6F5C]"
                                  }`}
                                >
                                  {mod.priority}
                                </span>
                              </div>
                              {mod.purpose && (
                                <p className="text-xs text-[#4B555B] leading-snug">
                                  {mod.purpose}
                                </p>
                              )}
                            </div>
                            <span className="shrink-0 font-display text-sm font-bold text-[#13191B] tabular-nums whitespace-nowrap">
                              {isOptional ? "+ " : ""}
                              {Number(mod.priceBs ?? 0).toLocaleString("es-BO")}{" "}
                              Bs.
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                </div>

                {/* Barra inferior fija de acciones (44px) */}
                <div className="shrink-0 px-5 sm:px-6 py-3.5 bg-[#F8F9FA] border-t border-[#13191B]/14 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      printProposalPdf(q.quote_data, {
                        code: q.proposal_code,
                        dateLabel: formatDateLabel(q.created_at),
                        companyName: q.company_name,
                        contactName: q.contact_name,
                        phone: q.phone,
                      })
                    }
                    className="min-h-[44px] px-3 py-2 text-xs font-semibold bg-white text-[#13191B] border border-[#13191B]/16 rounded-xl hover:border-[#1B4D6E] hover:text-[#1B4D6E] transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                    <span>Ver / Descargar PDF</span>
                  </button>

                  <a
                    href={buildWhatsAppUrl(q.phone, waText)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[44px] px-3 py-2 text-xs font-semibold bg-[#1E6F5C]/10 text-[#1E6F5C] border border-[#1E6F5C]/24 rounded-xl hover:bg-[#1E6F5C] hover:text-white transition-colors inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <MessageSquare
                      className="h-3.5 w-3.5 shrink-0"
                      strokeWidth={1.85}
                    />
                    <span>WhatsApp</span>
                  </a>

                  <button
                    type="button"
                    disabled={isOpening}
                    onClick={() => void handleOpenInQuoter(q)}
                    className="min-h-[44px] px-3 py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric hover:opacity-95 transition-opacity inline-flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-55 cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0" strokeWidth={1.85} />
                    <span>
                      {isOpening ? "Abriendo..." : "Abrir en Cotizador"}
                    </span>
                    {!isOpening && (
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                    )}
                  </button>
                </div>
              </aside>
            </div>
          );
        })()}
    </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8 space-y-6">
      <ToastBanner
        message={toastMsg}
        visible={toastVisible}
        onClose={() => setToastVisible(false)}
      />
      {content}
    </div>
  );
}
