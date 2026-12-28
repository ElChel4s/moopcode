"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { ToastBanner } from "@/core/ui/molecules/ToastBanner";
import { QuotesInbox } from "@/app/(admin)/quotes/_components/QuotesInbox";
import type { PublicQuoteRecord } from "@/lib/publicQuotesTypes";
import {
  approveReceiptAction,
  convertProspectToClientAction,
  createClientAction,
  createTicketAction,
  importClientEnvBlockAction,
  linkExistingTicketToQaAction,
  observeReceiptAction,
  registerManualBackupAction,
  resolveTelemetryAlertAction,
  revealClientSecretAction,
  toggleQaCheckItemAction,
  updateClientLifecycleAction,
  updateKillSwitchAction,
  updateTicketStatusAction,
  upsertClientSecretAction,
} from "../actions";
import type {
  ClientDocument,
  ClientOverviewItem,
  ClientRecord,
  DbServiceStatus,
  HostingMode,
  LicenseStatus,
  LifecycleStage,
  PaymentReceipt,
  PipelineStage,
  ProspectRecord,
  QaItem,
  ServiceStatus,
  SupportTicket,
  TicketKind,
  TicketPriority,
  TicketStatus,
} from "../_types";

interface ClientsWorkspaceProps {
  initialClients?: ClientOverviewItem[];
  initialProspects?: ProspectRecord[];
  initialDossierClient?: ClientRecord | null;
  pendingMigrationNotice: string | null;
  initialQuotes?: PublicQuoteRecord[];
  initialUnreadQuotes?: number;
  quotesTableMissing?: boolean;
  initialSection?: "clients" | "quotes";
}

const ACTIVITY_EVENT_LABELS: Record<string, string> = {
  MODULE_ADDED: "Módulo instalado",
  MODULE_UPGRADED: "Módulo actualizado",
  VERSION_UPDATED: "Versión actualizada",
  CONFIG_CHANGED: "Configuración cambiada",
  MANUAL_OVERRIDE: "Ajuste manual Kill-Switch",
};

const MESSAGE_TEMPLATES: {
  id: string;
  label: string;
  status: ServiceStatus;
  dbStatus: DbServiceStatus;
  message: string;
}[] = [
  {
    id: "reminder-3d",
    label: "Recordatorio cordial (3 días)",
    status: "Por vencer",
    dbStatus: "WARNING_DUE",
    message:
      "Aviso cordial: tu suscripción mensual de hosting vence en 3 días. Sube tu comprobante QR en el portal para mantener el servicio sin interrupciones.",
  },
  {
    id: "last-notice",
    label: "Último aviso de vencimiento",
    status: "Por vencer",
    dbStatus: "WARNING_DUE",
    message:
      "Último aviso: tu ciclo de hosting vence hoy a las 23:59. Por favor regulariza el pago vía QR para evitar la pausa automática del sistema.",
  },
  {
    id: "suspended-balance",
    label: "Suspensión por saldo pendiente",
    status: "Pausado",
    dbStatus: "SUSPENDED_UNPAID",
    message:
      "Tu acceso fue pausado temporalmente debido a un saldo o cuota de hosting pendiente. Sube tu comprobante QR en el portal para reactivar el sistema al instante.",
  },
];

const PIPELINE_STAGES: PipelineStage[] = [
  "Contacto",
  "Demo",
  "Cotizado",
  "Negociación",
  "Ganado",
];

const LIFECYCLE_STAGES: LifecycleStage[] = [
  "Prospecto",
  "Cotizado",
  "En desarrollo",
  "Entregado",
];

function serviceStatusToLicense(status: ServiceStatus): LicenseStatus {
  if (status === "Pausado") return "SUSPENDED_UNPAID";
  if (status === "Por vencer") return "WARNING_DUE";
  return "ACTIVE";
}

function getStatusStyles(status: ServiceStatus) {
  switch (status) {
    case "Activo":
      return {
        text: "text-[#0D5C54]",
        bg: "bg-[#0D5C54]/12",
        dot: "bg-[#0D5C54]",
        hex: "#0D5C54",
        border: "border-[#0D5C54]",
      };
    case "En prueba":
      return {
        text: "text-[#166088]",
        bg: "bg-[#166088]/12",
        dot: "bg-[#166088]",
        hex: "#166088",
        border: "border-[#166088]",
      };
    case "Por vencer":
      return {
        text: "text-[#166088]",
        bg: "bg-[#166088]/15",
        dot: "bg-[#166088]",
        hex: "#166088",
        border: "border-[#166088]",
      };
    case "Pausado":
      return {
        text: "text-[#832158]",
        bg: "bg-[#832158]/12",
        dot: "bg-[#832158]",
        hex: "#832158",
        border: "border-[#832158]",
      };
  }
}

function getLifecycleStyle(stage: LifecycleStage) {
  switch (stage) {
    case "Prospecto":
      return "bg-[#13191B]/8 text-[#4B555B] border-[#13191B]/15";
    case "Cotizado":
      return "bg-[#166088]/12 text-[#166088] border-[#166088]/25";
    case "En desarrollo":
      return "bg-[#832158]/12 text-[#832158] border-[#832158]/25";
    case "Entregado":
      return "bg-[#0D5C54]/12 text-[#0D5C54] border-[#0D5C54]/25";
  }
}

export function ClientsWorkspace({
  initialClients = [],
  initialProspects = [],
  initialDossierClient = null,
  pendingMigrationNotice,
  initialQuotes = [],
  initialUnreadQuotes = 0,
  quotesTableMissing = false,
  initialSection = "clients",
}: ClientsWorkspaceProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const clients = initialClients;
  const prospects = initialProspects;
  const activeClient = initialDossierClient;

  // Navegación Nivel 1: Clientes vs Cotizaciones recibidas
  const [mainSection, setMainSection] = useState<"clients" | "quotes">(
    initialSection
  );
  const [unreadQuotesCount, setUnreadQuotesCount] =
    useState<number>(initialUnreadQuotes);

  const handleSelectSection = (next: "clients" | "quotes") => {
    setMainSection(next);
    if (typeof window !== "undefined") {
      const url = next === "quotes" ? "/clients?tab=quotes" : "/clients";
      window.history.replaceState(null, "", url);
    }
  };

  // Navegación Nivel 1 vs Nivel 2
  const [generalTab, setGeneralTab] = useState<"clients" | "pipeline">(
    "clients"
  );
  const [dossierTab, setDossierTab] = useState<
    "overview" | "operations" | "vault" | "backups"
  >("overview");

  // Sub-pestaña Operaciones
  const [opsSubTab, setOpsSubTab] = useState<"qa" | "tickets" | "receipts">(
    "qa"
  );
  const [ticketKindFilter, setTicketKindFilter] = useState<
    "Todos" | TicketKind
  >("Todos");
  const [ticketStatusFilter, setTicketStatusFilter] = useState<
    "Todos" | TicketStatus
  >("Todos");

  // Filtros Nivel 1
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"Todos" | ServiceStatus>(
    "Todos"
  );
  const [stageFilter, setStageFilter] = useState<"Todos" | LifecycleStage>(
    "Todos"
  );

  // Kill-Switch
  const [draftMessages, setDraftMessages] = useState<Record<string, string>>(
    {}
  );
  const [showLicenseJson, setShowLicenseJson] = useState(false);
  const [confirmPauseOpen, setConfirmPauseOpen] = useState(false);

  // Bóveda .env (solo valores revelados bajo demanda)
  const [showAddSecret, setShowAddSecret] = useState(false);
  const [newSecretKey, setNewSecretKey] = useState("");
  const [newSecretVal, setNewSecretVal] = useState("");
  const [showImportEnv, setShowImportEnv] = useState(false);
  const [importEnvText, setImportEnvText] = useState("");
  const [revealedValues, setRevealedValues] = useState<Record<string, string>>(
    {}
  );
  const [loadingSecretId, setLoadingSecretId] = useState<string | null>(null);

  // Modales
  const [newClientModal, setNewClientModal] = useState(false);
  const [newClientName, setNewClientName] = useState("");
  const [newClientSystemType, setNewClientSystemType] = useState("");
  const [newClientSector, setNewClientSector] = useState("");
  const [newClientCity, setNewClientCity] = useState("La Paz");
  const [newClientContact, setNewClientContact] = useState("");
  const [newClientPhone, setNewClientPhone] = useState("");
  const [newClientDomain, setNewClientDomain] = useState("");
  const [newClientStage, setNewClientStage] =
    useState<LifecycleStage>("Prospecto");
  const [newClientDevTotal, setNewClientDevTotal] = useState(0);
  const [newClientDevPaid, setNewClientDevPaid] = useState(0);
  const [newClientHosting, setNewClientHosting] =
    useState<HostingMode>("Con hosting MoopCode");
  const [newClientHostingFee, setNewClientHostingFee] = useState(250);
  const [newClientNextDue, setNewClientNextDue] = useState("");

  const [newTicketModal, setNewTicketModal] = useState(false);
  const [newTicketTitle, setNewTicketTitle] = useState("");
  const [newTicketKind, setNewTicketKind] =
    useState<TicketKind>("Soporte / Error");
  const [newTicketPriority, setNewTicketPriority] =
    useState<TicketPriority>("Media");
  const [newTicketBs, setNewTicketBs] = useState("");
  const [newTicketQaId, setNewTicketQaId] = useState("");
  const [linkQaModalItem, setLinkQaModalItem] = useState<QaItem | null>(null);
  const [previewReceipt, setPreviewReceipt] = useState<PaymentReceipt | null>(
    null
  );
  const [observeTargetReceipt, setObserveTargetReceipt] =
    useState<PaymentReceipt | null>(null);
  const [observeNote, setObserveNote] = useState("");
  const [previewDoc, setPreviewDoc] = useState<ClientDocument | null>(null);

  // Toast
  const [toast, setToast] = useState<{
    message: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const notify = (
    message: string,
    actionLabel?: string,
    onAction?: () => void
  ) => {
    setToast({ message, actionLabel, onAction });
  };

  const buildPortalUrl = (portalToken: string) => {
    if (typeof window !== "undefined") {
      return `${window.location.origin}/portal/${portalToken}`;
    }
    return `/portal/${portalToken}`;
  };

  const copyText = (text: string, msg: string) => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => notify(msg))
        .catch(() => notify(msg));
    } else {
      const el = document.createElement("textarea");
      el.value = text;
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand("copy");
      } catch {
        // fallback best effort
      }
      document.body.removeChild(el);
      notify(msg);
    }
  };

  const refreshFromServer = () => {
    startTransition(() => {
      router.refresh();
    });
  };

  // Métricas Nivel 1
  const metrics = useMemo(() => {
    const active = clients.filter((c) => c.status === "Activo").length;
    const hostingDue = clients
      .filter((c) => c.status === "Por vencer" || c.status === "Pausado")
      .reduce((acc, c) => acc + c.hostingFeeBs, 0);
    const openTickets = clients.reduce(
      (acc, c) => acc + c.openTicketsCount,
      0
    );
    const pendingReceipts = clients.reduce(
      (acc, c) => acc + c.pendingReceiptsCount,
      0
    );
    return { active, hostingDue, openTickets, pendingReceipts };
  }, [clients]);

  const filteredClients = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return clients.filter((c) => {
      const matchesStatus =
        statusFilter === "Todos" || c.status === statusFilter;
      const matchesStage =
        stageFilter === "Todos" || c.lifecycleStage === stageFilter;
      const matchesQuery =
        !q ||
        c.name.toLowerCase().includes(q) ||
        c.systemType.toLowerCase().includes(q) ||
        c.sector.toLowerCase().includes(q) ||
        c.city.toLowerCase().includes(q) ||
        c.clientCode.toLowerCase().includes(q);
      return matchesStatus && matchesStage && matchesQuery;
    });
  }, [clients, searchQuery, statusFilter, stageFilter]);

  // Handlers conectados a Server Actions
  const handleCreateClient = async (e: FormEvent) => {
    e.preventDefault();
    if (!newClientName.trim()) return;

    const res = await createClientAction({
      businessName: newClientName.trim(),
      systemType: newClientSystemType.trim() || undefined,
      rubro: newClientSector.trim() || undefined,
      cityDepartment: newClientCity,
      contactName: newClientContact.trim() || undefined,
      contactWhatsapp: newClientPhone.trim() || undefined,
      appDomain: newClientDomain.trim() || undefined,
      lifecycleStage: newClientStage,
      devTotalBs: Math.max(0, Number(newClientDevTotal) || 0),
      devPaidBs: Math.max(0, Number(newClientDevPaid) || 0),
      hostingMode: newClientHosting,
      monthlyHostingBs: Math.max(0, Number(newClientHostingFee) || 0),
      nextDueDate: newClientNextDue.trim() || undefined,
    });

    if (!res.success) {
      notify(res.error);
      return;
    }

    setNewClientName("");
    setNewClientSystemType("");
    setNewClientSector("");
    setNewClientContact("");
    setNewClientPhone("");
    setNewClientDomain("");
    setNewClientDevTotal(0);
    setNewClientDevPaid(0);
    setNewClientNextDue("");
    setNewClientModal(false);
    setDossierTab("overview");
    notify(`Cliente "${res.businessName}" registrado en Supabase`);
    router.push(`/clients/${res.clientId}`);
  };

  const handleConvertProspect = async (prospect: ProspectRecord) => {
    const res = await convertProspectToClientAction(prospect.id);
    if (!res.success) {
      notify(res.error);
      return;
    }
    setGeneralTab("clients");
    setDossierTab("overview");
    notify(`${res.businessName} convertido a cliente en Supabase`);
    router.push(`/clients/${res.clientId}`);
  };

  const handleUpdateLifecycle = async (
    client: ClientRecord,
    stage: LifecycleStage
  ) => {
    const res = await updateClientLifecycleAction(client.id, stage);
    if (!res.success) {
      notify(res.error);
      return;
    }
    notify(`Etapa actualizada a ${stage}`);
    refreshFromServer();
  };

  const handleKillSwitchSelect = async (target: ServiceStatus) => {
    if (!activeClient || target === activeClient.status) return;
    if (target === "Pausado") {
      setConfirmPauseOpen(true);
      return;
    }
    const currentMessage =
      draftMessages[activeClient.id] ?? activeClient.serviceMessage;
    const res = await updateKillSwitchAction(activeClient.id, {
      service_status: target,
      suspension_message: currentMessage,
    });
    if (!res.success) {
      notify(res.error);
      return;
    }
    notify(`Estado de ${activeClient.name} actualizado a ${target}`);
    refreshFromServer();
  };

  const handleSaveKillSwitchMessage = async (
    client: ClientRecord,
    targetStatus?: ServiceStatus,
    overrideMessage?: string
  ) => {
    const msg =
      overrideMessage ?? draftMessages[client.id] ?? client.serviceMessage;
    const statusToSave = targetStatus ?? client.status;

    const res = await updateKillSwitchAction(client.id, {
      service_status: statusToSave,
      suspension_message: msg,
    });
    if (!res.success) {
      notify(res.error);
      return;
    }
    notify("Configuración de Kill-Switch guardada en Supabase");
    refreshFromServer();
  };

  // Bóveda .env AES-256-GCM
  const handleAddSecret = async () => {
    if (!activeClient || !newSecretKey.trim() || !newSecretVal.trim()) return;
    const res = await upsertClientSecretAction(
      activeClient.id,
      newSecretKey.trim(),
      newSecretVal.trim()
    );
    if (!res.success) {
      notify(res.error);
      return;
    }
    const targetId = activeClient.secrets.find((s) => s.key === res.key)?.id;
    if (targetId) {
      setRevealedValues((prev) => {
        const next = { ...prev };
        delete next[targetId];
        return next;
      });
    }
    setNewSecretKey("");
    setNewSecretVal("");
    setShowAddSecret(false);
    notify(`Secreto ${res.key} cifrado (AES-256-GCM) y guardado`);
    refreshFromServer();
  };

  const handleImportEnvBlock = async () => {
    if (!activeClient || !importEnvText.trim()) return;
    const res = await importClientEnvBlockAction(
      activeClient.id,
      importEnvText
    );
    if (!res.success) {
      notify(res.error);
      return;
    }
    setImportEnvText("");
    setShowImportEnv(false);
    notify(`${res.importedCount} variables cifradas e importadas`);
    refreshFromServer();
  };

  const handleToggleRevealSecret = async (secretId: string) => {
    if (revealedValues[secretId] !== undefined) {
      setRevealedValues((prev) => {
        const next = { ...prev };
        delete next[secretId];
        return next;
      });
      return;
    }

    setLoadingSecretId(secretId);
    try {
      const res = await revealClientSecretAction(secretId, "VIEWED");
      if (!res.success) {
        notify(res.error);
        return;
      }
      setRevealedValues((prev) => ({ ...prev, [secretId]: res.value }));
      notify(`Acceso auditado: VIEWED ${res.key}`);
    } finally {
      setLoadingSecretId(null);
    }
  };

  const handleCopySecret = async (secretId: string) => {
    setLoadingSecretId(secretId);
    try {
      const res = await revealClientSecretAction(secretId, "COPIED");
      if (!res.success) {
        notify(res.error);
        return;
      }
      copyText(res.value, `${res.key} copiado y registrado en auditoría`);
    } finally {
      setLoadingSecretId(null);
    }
  };

  // QA, Tickets y Pagos QR
  const handleToggleQa = async (item: QaItem) => {
    const res = await toggleQaCheckItemAction(item.id, !item.checked);
    if (!res.success) {
      notify(res.error);
      return;
    }
    notify(
      !item.checked
        ? "Casilla QA marcada como verificada"
        : "Casilla QA reabierta"
    );
    refreshFromServer();
  };

  const handleCreateTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeClient || !newTicketTitle.trim()) return;

    const res = await createTicketAction(activeClient.id, {
      subject: newTicketTitle.trim(),
      kind: newTicketKind,
      priority: newTicketPriority,
      estimatedBs:
        newTicketKind === "Cambio / Nuevo módulo" && Number(newTicketBs) > 0
          ? Number(newTicketBs)
          : undefined,
      linkedQaId: newTicketQaId || undefined,
    });

    if (!res.success) {
      notify(res.error);
      return;
    }

    setNewTicketTitle("");
    setNewTicketBs("");
    setNewTicketQaId("");
    setNewTicketModal(false);
    setDossierTab("operations");
    setOpsSubTab("tickets");
    notify(`Ticket ${res.code} guardado en Supabase`);
    refreshFromServer();
  };

  const handleTicketStatusChange = async (
    ticket: SupportTicket,
    nextStatus: TicketStatus
  ) => {
    if (!activeClient) return;
    const res = await updateTicketStatusAction(ticket.id, nextStatus);
    if (!res.success) {
      notify(res.error);
      return;
    }

    if (nextStatus === "Resuelto" && ticket.linkedQaId) {
      const qaTarget = activeClient.qaChecklist.find(
        (q) => q.id === ticket.linkedQaId
      );
      if (qaTarget && !qaTarget.checked) {
        notify(`${ticket.code} resuelto.`, "Aprobar casilla QA", async () => {
          await toggleQaCheckItemAction(qaTarget.id, true);
          setToast(null);
          refreshFromServer();
        });
        refreshFromServer();
        return;
      }
    }

    notify(`${ticket.code} actualizado a "${nextStatus}"`);
    refreshFromServer();
  };

  const handleApproveReceipt = async (rec: PaymentReceipt) => {
    const res = await approveReceiptAction(rec.id);
    if (!res.success) {
      notify(res.error);
      return;
    }

    if (res.clientWasPaused) {
      notify(
        `Pago ${rec.reference} validado para ${res.clientName}.`,
        "Reactivar Kill-Switch",
        async () => {
          const ksRes = await updateKillSwitchAction(res.clientId, {
            service_status: "ACTIVE",
            suspension_message: "Licencia activa y verificada.",
          });
          if (ksRes.success) {
            setDraftMessages((prev) => ({
              ...prev,
              [res.clientId]: "Licencia activa y verificada.",
            }));
            notify(`Servicio de ${res.clientName} reactivado`);
            refreshFromServer();
          } else {
            notify(ksRes.error);
          }
        }
      );
    } else {
      notify(`Pago ${rec.reference} validado`);
    }
    refreshFromServer();
  };

  const handleSubmitObserveReceipt = async (e: FormEvent) => {
    e.preventDefault();
    if (!observeTargetReceipt || !observeNote.trim()) return;
    const res = await observeReceiptAction(
      observeTargetReceipt.id,
      observeNote.trim()
    );
    if (!res.success) {
      notify(res.error);
      return;
    }
    setObserveTargetReceipt(null);
    setObserveNote("");
    notify("Comprobante marcado como observado");
    refreshFromServer();
  };

  const handleRegisterManualBackup = async () => {
    if (!activeClient) return;
    const res = await registerManualBackupAction(activeClient.id);
    if (!res.success) {
      notify(res.error);
      return;
    }
    notify("Respaldo manual registrado en client_backups");
    refreshFromServer();
  };

  return (
    <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8 relative">
      <ToastBanner
        message={toast?.message ?? ""}
        visible={toast !== null}
        actionLabel={toast?.actionLabel}
        onAction={toast?.onAction}
        onClose={() => setToast(null)}
        durationMs={toast?.actionLabel ? 6500 : 3600}
      />

      {pendingMigrationNotice && (
        <div className="mb-5 px-4 py-3 rounded-xl bg-[#166088]/10 border border-[#166088]/25 text-xs text-[#166088] flex items-center justify-between gap-3">
          <span>{pendingMigrationNotice}</span>
          {isPending && (
            <span className="font-medium shrink-0">Sincronizando...</span>
          )}
        </div>
      )}

      {/* =====================================================================
          NIVEL 1 — VISTA GENERAL
          ===================================================================== */}
      {!activeClient ? (
        <div>
          <header className="flex flex-col xl:flex-row xl:items-center justify-between gap-5 pb-6 border-b border-[#13191B]/15">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#13191B]">
                Clientes, Respaldos y Bóveda
              </h1>
              <p className="text-sm text-[#4B555B] mt-0.5">
                Instancias en producción, Kill-Switch remoto, QA, pagos QR y
                llaves AES-256-GCM.
              </p>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-5 sm:gap-7 shrink-0">
              <div className="flex flex-nowrap items-center gap-4 sm:gap-5 shrink-0">
                <div className="shrink-0">
                  <span className="block text-[11px] text-[#788288] whitespace-nowrap">
                    Activos
                  </span>
                  <span className="font-display text-xl font-semibold tabular-nums text-[#0D5C54]">
                    {metrics.active}
                  </span>
                </div>
                <div className="h-7 w-px bg-[#13191B]/15 shrink-0" />
                <div className="shrink-0">
                  <span className="block text-[11px] text-[#788288] whitespace-nowrap">
                    Hosting por cobrar
                  </span>
                  <span className="font-display text-xl font-semibold tabular-nums text-[#832158] whitespace-nowrap">
                    Bs. {metrics.hostingDue}
                  </span>
                </div>
                <div className="h-7 w-px bg-[#13191B]/15 shrink-0" />
                <div className="shrink-0">
                  <span className="block text-[11px] text-[#788288] whitespace-nowrap">
                    Tickets abiertos
                  </span>
                  <span className="font-display text-xl font-semibold tabular-nums text-[#166088]">
                    {metrics.openTickets}
                  </span>
                </div>
                <div className="h-7 w-px bg-[#13191B]/15 shrink-0" />
                <div className="shrink-0">
                  <span className="block text-[11px] text-[#788288] whitespace-nowrap">
                    Pagos QR por ver
                  </span>
                  <span className="font-display text-xl font-semibold tabular-nums text-[#13191B]">
                    {metrics.pendingReceipts}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setNewClientModal(true)}
                className="px-5 py-2.5 bg-[#832158] text-white text-sm font-medium btn-asymmetric hover:opacity-95 shadow-sm whitespace-nowrap shrink-0"
              >
                Registrar nuevo cliente
              </button>
            </div>
          </header>

          {/* Selector superior: Clientes vs Cotizaciones recibidas */}
          <div className="mt-5 mb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Secciones de Clientes"
              className="inline-flex w-full sm:w-auto items-center p-1 rounded-[18px_6px_18px_6px] bg-[#E6E8E9] border border-[#13191B]/12"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mainSection === "clients"}
                onClick={() => handleSelectSection("clients")}
                className={`flex-1 sm:flex-none min-h-[40px] px-4 sm:px-5 py-2 text-xs sm:text-sm font-semibold rounded-[14px_4px_14px_4px] transition-all whitespace-nowrap cursor-pointer ${
                  mainSection === "clients"
                    ? "bg-[#F2F4F5] text-[#13191B] border border-[#13191B]/14 shadow-[0_2px_8px_-4px_rgba(19,25,27,0.16)]"
                    : "text-[#4B555B] border border-transparent hover:text-[#13191B]"
                }`}
              >
                Clientes
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mainSection === "quotes"}
                onClick={() => handleSelectSection("quotes")}
                className={`flex-1 sm:flex-none min-h-[40px] px-4 sm:px-5 py-2 text-xs sm:text-sm font-semibold rounded-[14px_4px_14px_4px] transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer ${
                  mainSection === "quotes"
                    ? "bg-[#F2F4F5] text-[#832158] border border-[#832158]/26 shadow-[0_2px_8px_-4px_rgba(131,33,88,0.18)]"
                    : "text-[#4B555B] border border-transparent hover:text-[#13191B]"
                }`}
              >
                <span>Cotizaciones recibidas</span>
                {unreadQuotesCount > 0 && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#832158] text-white text-[11px] font-semibold inline-flex items-center justify-center tabular-nums leading-none">
                    {unreadQuotesCount > 99 ? "99+" : unreadQuotesCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {mainSection === "quotes" ? (
            <QuotesInbox
              embedded
              initialQuotes={initialQuotes}
              initialUnreadCount={unreadQuotesCount}
              tableMissing={quotesTableMissing}
              onUnreadCountChange={setUnreadQuotesCount}
              onNotify={(msg) => notify(msg)}
            />
          ) : (
            <>
              <div className="flex flex-nowrap overflow-x-auto items-center gap-x-8 border-b border-[#13191B]/15 mb-6 custom-scroll">
                <button
                  type="button"
                  onClick={() => setGeneralTab("clients")}
                  className={`mc-tab-btn shrink-0 ${
                    generalTab === "clients" ? "is-active" : ""
                  }`}
                >
                  Clientes Activos ({clients.length})
                </button>
                <button
                  type="button"
                  onClick={() => setGeneralTab("pipeline")}
                  className={`mc-tab-btn shrink-0 ${
                    generalTab === "pipeline" ? "is-active" : ""
                  }`}
                >
                  Prospectos y Pipeline ({prospects.length})
                </button>
              </div>

          {generalTab === "clients" ? (
            <div className="space-y-4">
              {/* Filtros compactos */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Buscar negocio, código, sistema, ciudad o módulo..."
                  className="w-full lg:max-w-sm px-4 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/16 rounded-xl focus:outline-none focus:border-[#832158]"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  {(["Todos", ...LIFECYCLE_STAGES] as const).map((stg) => (
                    <button
                      key={stg}
                      type="button"
                      onClick={() => setStageFilter(stg)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg border ${
                        stageFilter === stg
                          ? "bg-[#832158] text-white border-[#832158]"
                          : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                      }`}
                    >
                      {stg}
                    </button>
                  ))}
                  <span className="h-4 w-px bg-[#13191B]/15 mx-1" />
                  {(["Todos", "Activo", "Por vencer", "Pausado"] as const).map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setStatusFilter(st)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                          statusFilter === st
                            ? "bg-[#13191B] text-white"
                            : "bg-[#F8F9FA] text-[#4B555B] border border-[#13191B]/14"
                        }`}
                      >
                        {st}
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Lista de clientes reales */}
              {filteredClients.length === 0 ? (
                <ArchitectPanel rail="left" className="p-8 text-center space-y-2">
                  <p className="text-sm font-medium text-[#13191B]">
                    No hay clientes registrados con ese filtro todavía.
                  </p>
                  <p className="text-xs text-[#4B555B]">
                    Usa &ldquo;Registrar nuevo cliente&rdquo; o convierte un
                    prospecto ganado desde la pestaña Pipeline.
                  </p>
                </ArchitectPanel>
              ) : (
                <div className="space-y-3">
                  {filteredClients.map((client) => {
                    const stStyle = getStatusStyles(client.status);
                    const openTck = client.openTicketsCount;
                    const pendQr = client.pendingReceiptsCount;
                    const openAlerts = client.openAlertsCount;

                    return (
                      <ArchitectPanel
                        key={client.id}
                        as="article"
                        rail="left"
                        className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="font-display text-lg font-semibold text-[#13191B]">
                              {client.name}
                            </h2>
                            <span className="text-[11px] font-medium text-[#788288] tabular-nums">
                              {client.clientCode}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${getLifecycleStyle(
                                client.lifecycleStage
                              )}`}
                            >
                              {client.lifecycleStage}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-semibold ${stStyle.bg} ${stStyle.text}`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${stStyle.dot}`}
                              />
                              {client.status}
                            </span>
                            {pendQr > 0 && (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#832158]/10 text-[#832158]">
                                {pendQr} QR por verificar
                              </span>
                            )}
                            {openTck > 0 && (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#166088]/10 text-[#166088]">
                                {openTck} ticket(s)
                              </span>
                            )}
                            {openAlerts > 0 && (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-[#832158]/12 text-[#832158]">
                                {openAlerts} alerta(s) técnica(s)
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-[#4B555B]">
                            {client.systemType} · {client.city} ·{" "}
                            {client.usesHosting}
                            {client.pendingDevBalanceBs > 0 && (
                              <span className="font-semibold text-[#832158] ml-2 tabular-nums">
                                Saldo: Bs. {client.pendingDevBalanceBs}
                              </span>
                            )}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {client.phone && client.phone !== "Sin WhatsApp" && (
                            <a
                              href={`https://wa.me/${client.phone.replace(
                                /[^0-9]/g,
                                ""
                              )}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-3 py-1.5 text-xs font-medium bg-[#0D5C54]/10 text-[#0D5C54] border border-[#0D5C54]/20 btn-asymmetric hover:bg-[#0D5C54] hover:text-white transition-colors"
                            >
                              WhatsApp
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              copyText(
                                buildPortalUrl(client.portalToken),
                                "Enlace del portal copiado"
                              )
                            }
                            className="px-3 py-1.5 text-xs font-medium bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/18 btn-asymmetric hover:border-[#166088]"
                          >
                            Copiar portal
                          </button>
                          <Link
                            href={`/clients/${client.id}`}
                            className="px-4 py-1.5 text-xs font-semibold bg-[#13191B] text-white btn-asymmetric hover:bg-[#832158]"
                          >
                            Abrir expediente
                          </Link>
                        </div>
                      </ArchitectPanel>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 items-start">
              {PIPELINE_STAGES.map((stage) => {
                const items = prospects.filter((p) => p.stage === stage);
                return (
                  <ArchitectPanel
                    key={stage}
                    rail="top"
                    className="p-4 min-h-[240px]"
                  >
                    <div className="flex items-center justify-between mb-3 pb-2 border-b border-[#13191B]/12">
                      <h3 className="font-display text-sm font-semibold text-[#13191B]">
                        {stage}
                      </h3>
                      <span className="text-xs font-medium tabular-nums text-[#788288]">
                        {items.length}
                      </span>
                    </div>
                    <div className="space-y-3">
                      {items.length === 0 ? (
                        <p className="text-[11px] text-[#788288] py-4 text-center">
                          Sin prospectos en esta etapa
                        </p>
                      ) : (
                        items.map((p) => (
                          <div
                            key={p.id}
                            className="p-3 rounded-xl bg-[#F8F9FA] border border-[#13191B]/14 space-y-2"
                          >
                            <div className="font-semibold text-sm text-[#13191B] leading-snug">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-[#788288]">
                              {p.sector} — {p.city}
                            </div>
                            <div className="font-display text-sm font-semibold tabular-nums text-[#166088]">
                              Bs. {p.estimatedBs}
                            </div>
                            {stage === "Ganado" && (
                              <button
                                type="button"
                                onClick={() => handleConvertProspect(p)}
                                className="w-full py-1.5 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
                              >
                                Convertir a cliente
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  </ArchitectPanel>
                );
              })}
            </div>
          )}
            </>
          )}
        </div>
      ) : (
        /* =====================================================================
           NIVEL 2 — EXPEDIENTE COMPACTO UNIFICADO
           ===================================================================== */
        <div className="space-y-5">
          {/* Cabecera fija del expediente */}
          <ArchitectPanel rail="top" className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <Link
                href="/clients"
                className="text-xs sm:text-sm font-medium text-[#4B555B] hover:text-[#832158]"
              >
                ← Volver a clientes
              </Link>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    buildPortalUrl(activeClient.portalToken),
                    "Enlace del portal copiado"
                  )
                }
                className="px-3 py-1.5 text-xs font-medium bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/18 btn-asymmetric hover:border-[#166088]"
              >
                Copiar portal
              </button>
            </div>

            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <h1 className="font-display text-2xl font-semibold text-[#13191B]">
                    {activeClient.name}
                  </h1>
                  <span className="text-xs font-medium text-[#788288] tabular-nums">
                    {activeClient.clientCode}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold ${
                      getStatusStyles(activeClient.status).bg
                    } ${getStatusStyles(activeClient.status).text}`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        getStatusStyles(activeClient.status).dot
                      }`}
                    />
                    {activeClient.status}
                  </span>
                </div>
                <p className="text-xs text-[#4B555B] mt-1">
                  {activeClient.systemType} · {activeClient.city} ·{" "}
                  {activeClient.contactName}
                  {activeClient.domain ? ` · ${activeClient.domain}` : ""}
                </p>
              </div>

              {/* Micro-resumen financiero */}
              <div className="flex flex-wrap items-center gap-4 px-4 py-2 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 text-xs">
                <div>
                  <span className="block text-[10px] text-[#788288]">
                    Desarrollo
                  </span>
                  <span className="font-display text-sm font-semibold tabular-nums text-[#13191B]">
                    Bs. {activeClient.devTotalBs}
                  </span>
                </div>
                <div className="h-6 w-px bg-[#13191B]/12" />
                <div>
                  <span className="block text-[10px] text-[#788288]">
                    Pagado
                  </span>
                  <span className="font-display text-sm font-semibold tabular-nums text-[#0D5C54]">
                    Bs. {activeClient.devPaidBs}
                  </span>
                </div>
                <div className="h-6 w-px bg-[#13191B]/12" />
                <div>
                  <span className="block text-[10px] text-[#788288]">Saldo</span>
                  <span
                    className={`font-display text-sm font-semibold tabular-nums ${
                      activeClient.pendingDevBalanceBs > 0
                        ? "text-[#832158]"
                        : "text-[#0D5C54]"
                    }`}
                  >
                    {activeClient.pendingDevBalanceBs > 0
                      ? `Bs. ${activeClient.pendingDevBalanceBs}`
                      : "Al día"}
                  </span>
                </div>
                <div className="h-6 w-px bg-[#13191B]/12" />
                <div>
                  <span className="block text-[10px] text-[#788288]">
                    Hosting ({activeClient.nextHostingDue})
                  </span>
                  <span className="font-display text-sm font-semibold tabular-nums text-[#166088]">
                    {activeClient.hostingFeeBs > 0
                      ? `Bs. ${activeClient.hostingFeeBs} al mes`
                      : "No aplica"}
                  </span>
                </div>
              </div>
            </div>

            {/* Selector de etapa */}
            <div className="mt-4 pt-3 border-t border-[#13191B]/12 flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#788288] mr-1">Etapa:</span>
              {LIFECYCLE_STAGES.map((stg) => (
                <button
                  key={stg}
                  type="button"
                  onClick={() => handleUpdateLifecycle(activeClient, stg)}
                  className={`px-3 py-1 text-xs font-semibold rounded-lg border ${
                    activeClient.lifecycleStage === stg
                      ? "bg-[#832158] text-white border-[#832158]"
                      : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                  }`}
                >
                  {stg}
                </button>
              ))}
            </div>
          </ArchitectPanel>

          {/* 4 pestañas limpias del expediente */}
          <div className="flex flex-nowrap overflow-x-auto items-center gap-x-7 border-b border-[#13191B]/15 custom-scroll">
            <button
              type="button"
              onClick={() => setDossierTab("overview")}
              className={`mc-tab-btn shrink-0 ${
                dossierTab === "overview" ? "is-active" : ""
              }`}
            >
              Kill-Switch y Control
            </button>
            <button
              type="button"
              onClick={() => setDossierTab("operations")}
              className={`mc-tab-btn shrink-0 ${
                dossierTab === "operations" ? "is-active" : ""
              }`}
            >
              QA, Tickets y Pagos QR (
              {activeClient.tickets.filter(
                (t) => t.status !== "Resuelto" && t.status !== "Rechazado"
              ).length +
                activeClient.receipts.filter(
                  (r) => r.status === "Por verificar"
                ).length}
              )
            </button>
            <button
              type="button"
              onClick={() => setDossierTab("vault")}
              className={`mc-tab-btn shrink-0 ${
                dossierTab === "vault" ? "is-active" : ""
              }`}
            >
              Bóveda .env ({activeClient.secrets.length})
            </button>
            <button
              type="button"
              onClick={() => setDossierTab("backups")}
              className={`mc-tab-btn shrink-0 ${
                dossierTab === "backups" ? "is-active" : ""
              }`}
            >
              Respaldos, Docs y Bitácora
            </button>
          </div>

          {/* -------------------------------------------------------------------
              TAB 1: KILL-SWITCH REMOTO CON VISTA PREVIA EN VIVO
              ------------------------------------------------------------------- */}
          {dossierTab === "overview" &&
            (() => {
              const licenseCode = serviceStatusToLicense(activeClient.status);
              const stMeta = getStatusStyles(activeClient.status);
              const currentMsg =
                draftMessages[activeClient.id] ?? activeClient.serviceMessage;
              const portalUrl = buildPortalUrl(activeClient.portalToken);
              const payload = {
                client_code: activeClient.clientCode,
                service_status: activeClient.rawServiceStatus,
                status: licenseCode,
                message:
                  activeClient.status === "Activo"
                    ? "Licencia activa y verificada."
                    : currentMsg,
                portal_url: portalUrl,
                updated_at: activeClient.lastUpdatedAt,
              };

              return (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  <ArchitectPanel
                    rail="left"
                    className="lg:col-span-6 p-6 space-y-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#13191B]/12">
                      <div>
                        <h2 className="font-display text-lg font-semibold text-[#13191B]">
                          Control Remoto de Licencia (Kill-Switch)
                        </h2>
                        <p className="text-xs text-[#4B555B]">
                          Código: {activeClient.clientCode} ·{" "}
                          {activeClient.domain || "sin dominio"}
                        </p>
                      </div>
                      <span className="font-mono-tech text-[11px] px-2.5 py-1 rounded bg-[#F8F9FA] border border-[#13191B]/14">
                        {licenseCode}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {(
                        [
                          {
                            status: "Activo" as ServiceStatus,
                            code: "ACTIVE",
                            desc: "Acceso total",
                          },
                          {
                            status: "Por vencer" as ServiceStatus,
                            code: "WARNING_DUE",
                            desc: "Aviso cordial",
                          },
                          {
                            status: "Pausado" as ServiceStatus,
                            code: "SUSPENDED_UNPAID",
                            desc: "Bloqueo temporal",
                          },
                        ] as const
                      ).map((opt) => {
                        const om = getStatusStyles(opt.status);
                        const isSel = activeClient.status === opt.status;
                        return (
                          <button
                            key={opt.status}
                            type="button"
                            onClick={() => handleKillSwitchSelect(opt.status)}
                            className={`text-left p-3 rounded-xl border transition-all ${
                              isSel
                                ? `bg-white border-2 ${om.border} shadow-sm`
                                : "bg-[#F8F9FA] border-[#13191B]/14 hover:border-[#13191B]/35"
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-sm font-semibold text-[#13191B]">
                                {opt.status}
                              </span>
                              <span
                                className="w-2 h-2 rounded-full"
                                style={{ backgroundColor: om.hex }}
                              />
                            </div>
                            <div className="font-mono-tech text-[10px] text-[#788288] mt-0.5">
                              {opt.code}
                            </div>
                            <div className="text-[11px] text-[#4B555B] mt-1">
                              {opt.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {MESSAGE_TEMPLATES.map((tpl) => (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => {
                              setDraftMessages((prev) => ({
                                ...prev,
                                [activeClient.id]: tpl.message,
                              }));
                              if (
                                tpl.status === "Pausado" &&
                                activeClient.status !== "Pausado"
                              ) {
                                setConfirmPauseOpen(true);
                              } else {
                                handleSaveKillSwitchMessage(
                                  activeClient,
                                  tpl.status,
                                  tpl.message
                                );
                              }
                            }}
                            className="px-2.5 py-1 text-[11px] font-medium rounded-lg bg-[#F8F9FA] text-[#4B555B] border border-[#13191B]/14 hover:text-[#13191B]"
                          >
                            {tpl.label}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={3}
                        value={currentMsg}
                        onChange={(e) =>
                          setDraftMessages((prev) => ({
                            ...prev,
                            [activeClient.id]: e.target.value,
                          }))
                        }
                        className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-xl focus:outline-none focus:border-[#832158]"
                      />
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            handleSaveKillSwitchMessage(activeClient)
                          }
                          className="px-4 py-1.5 text-xs font-semibold bg-[#13191B] text-white btn-asymmetric hover:bg-[#0D5C54]"
                        >
                          Guardar mensaje
                        </button>
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#F8F9FA] border border-[#13191B]/14 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowLicenseJson((v) => !v)}
                        className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-medium text-[#13191B]"
                      >
                        <span>
                          Respuesta en vivo de{" "}
                          <code className="font-mono-tech text-[#166088]">
                            /api/license?client_code={activeClient.clientCode}
                          </code>
                        </span>
                        <span className="text-[#788288]">
                          {showLicenseJson ? "Ocultar ▲" : "Ver JSON ▼"}
                        </span>
                      </button>
                      {showLicenseJson && (
                        <pre className="font-mono-tech text-[11px] p-3 border-t border-[#13191B]/10 bg-[#E6E8E9]/65 overflow-x-auto">
                          {JSON.stringify(payload, null, 2)}
                        </pre>
                      )}
                    </div>
                  </ArchitectPanel>

                  {/* Vista previa en vivo */}
                  <ArchitectPanel
                    rail="top"
                    className="lg:col-span-6 p-6 space-y-3"
                  >
                    <div className="flex items-center justify-between pb-2 border-b border-[#13191B]/12">
                      <h3 className="font-display text-lg font-semibold text-[#13191B]">
                        Vista previa en vivo
                      </h3>
                      <span
                        className={`px-2.5 py-0.5 rounded text-[11px] font-semibold ${stMeta.bg} ${stMeta.text}`}
                      >
                        {activeClient.status}
                      </span>
                    </div>

                    <div className="rounded-2xl border border-[#13191B]/18 bg-[#E6E8E9] overflow-hidden">
                      <div className="px-4 py-2 bg-[#F2F4F5] border-b border-[#13191B]/12 text-[11px] font-mono-tech text-[#4B555B] text-center truncate">
                        https://{activeClient.domain || "cliente.bo"}/app
                      </div>
                      {activeClient.status === "Pausado" ? (
                        <div className="p-8 flex items-center justify-center min-h-[260px]">
                          <div className="max-w-sm w-full bg-[#F8F9FA] border border-[#832158]/30 btn-asymmetric p-6 text-center space-y-3 shadow-sm">
                            <div className="mx-auto w-9 h-9 rounded-full bg-[#832158]/12 flex items-center justify-center">
                              <span className="w-3 h-3 rounded-full bg-[#832158]" />
                            </div>
                            <h4 className="font-display text-lg font-semibold text-[#13191B]">
                              Acceso temporalmente en pausa
                            </h4>
                            <p className="text-xs text-[#4B555B] leading-relaxed bg-[#F2F4F5] p-3 rounded-xl">
                              {currentMsg}
                            </p>
                            <div className="flex flex-col sm:flex-row justify-center gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(
                                    portalUrl,
                                    "Enlace del portal QR copiado"
                                  )
                                }
                                className="px-4 py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
                              >
                                Copiar enlace del portal QR
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="min-h-[260px] bg-[#F8F9FA]">
                          {activeClient.status === "Por vencer" && (
                            <div className="px-4 py-2.5 bg-[#166088] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                              <span>{currentMsg}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  copyText(
                                    portalUrl,
                                    "Enlace del portal QR copiado"
                                  )
                                }
                                className="px-2.5 py-1 bg-white text-[#166088] font-semibold rounded-md shrink-0"
                              >
                                Copiar enlace QR
                              </button>
                            </div>
                          )}
                          <div className="p-5 space-y-4">
                            <div className="flex items-center justify-between">
                              <span className="font-display font-semibold text-[#13191B]">
                                {activeClient.name}
                              </span>
                              <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-[#0D5C54]/12 text-[#0D5C54]">
                                Licencia verificada
                              </span>
                            </div>
                            <div className="grid grid-cols-3 gap-2.5 text-xs">
                              <div className="p-2.5 rounded-lg bg-[#F2F4F5]">
                                <span className="block text-[10px] text-[#788288]">
                                  Módulos
                                </span>
                                <strong className="font-display text-sm tabular-nums">
                                  {activeClient.modules.length}
                                </strong>
                              </div>
                              <div className="p-2.5 rounded-lg bg-[#F2F4F5]">
                                <span className="block text-[10px] text-[#788288]">
                                  Avance
                                </span>
                                <strong className="font-display text-sm tabular-nums">
                                  {activeClient.progress}%
                                </strong>
                              </div>
                              <div className="p-2.5 rounded-lg bg-[#F2F4F5]">
                                <span className="block text-[10px] text-[#788288]">
                                  Horas
                                </span>
                                <strong className="font-display text-sm text-[#166088] tabular-nums">
                                  {activeClient.hoursInvested} h
                                </strong>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  </ArchitectPanel>
                </div>
              );
            })()}

          {/* -------------------------------------------------------------------
              TAB 2: OPERACIONES (QA, TICKETS SOPORTE/CAMBIOS Y COMPROBANTES QR)
              ------------------------------------------------------------------- */}
          {dossierTab === "operations" &&
            (() => {
              const qaDone = activeClient.qaChecklist.filter(
                (q) => q.checked
              ).length;
              const qaTotal = activeClient.qaChecklist.length;
              const qaPct = qaTotal ? Math.round((qaDone / qaTotal) * 100) : 0;
              const openTck = activeClient.tickets.filter(
                (t) => t.status !== "Resuelto" && t.status !== "Rechazado"
              ).length;
              const pendRec = activeClient.receipts.filter(
                (r) => r.status === "Por verificar"
              ).length;
              const validatedBs = activeClient.receipts
                .filter((r) => r.status === "Validado")
                .reduce((a, r) => a + r.amountBs, 0);
              const pendingBs = activeClient.receipts
                .filter((r) => r.status === "Por verificar")
                .reduce((a, r) => a + r.amountBs, 0);
              const visibleTickets = activeClient.tickets.filter(
                (t) =>
                  (ticketKindFilter === "Todos" ||
                    t.kind === ticketKindFilter) &&
                  (ticketStatusFilter === "Todos" ||
                    t.status === ticketStatusFilter)
              );

              return (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setOpsSubTab("qa")}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-xl border ${
                          opsSubTab === "qa"
                            ? "bg-[#13191B] text-white border-[#13191B]"
                            : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                        }`}
                      >
                        Checklist QA ({qaDone} de {qaTotal})
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpsSubTab("tickets")}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-xl border ${
                          opsSubTab === "tickets"
                            ? "bg-[#13191B] text-white border-[#13191B]"
                            : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                        }`}
                      >
                        Tickets de Cambio y Soporte ({openTck} abiertos)
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpsSubTab("receipts")}
                        className={`px-3.5 py-2 text-xs font-semibold rounded-xl border ${
                          opsSubTab === "receipts"
                            ? "bg-[#13191B] text-white border-[#13191B]"
                            : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                        }`}
                      >
                        Comprobantes QR ({pendRec} por verificar)
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNewTicketQaId("");
                        setNewTicketModal(true);
                      }}
                      className="px-4 py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
                    >
                      + Nuevo ticket
                    </button>
                  </div>

                  {opsSubTab === "qa" && (
                    <ArchitectPanel rail="left" className="p-6 space-y-5">
                      <div className="space-y-1.5 pb-3 border-b border-[#13191B]/12">
                        <div className="flex justify-between text-sm">
                          <span className="font-display font-semibold text-[#13191B]">
                            Progreso QA de Entrega
                          </span>
                          <span className="font-display font-semibold text-[#0D5C54] tabular-nums">
                            {qaPct}% listo
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-[#13191B]/12 overflow-hidden">
                          <div
                            className="h-full bg-[#0D5C54] rounded-full transition-all"
                            style={{ width: `${qaPct}%` }}
                          />
                        </div>
                      </div>
                      {activeClient.qaChecklist.length === 0 ? (
                        <p className="text-xs text-[#788288] text-center py-6">
                          Sin casillas QA registradas para este cliente.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {activeClient.qaChecklist.map((item) => {
                            const linked = activeClient.tickets.filter(
                              (t) => t.linkedQaId === item.id
                            );
                            const openCnt = linked.filter(
                              (t) =>
                                t.status !== "Resuelto" &&
                                t.status !== "Rechazado"
                            ).length;
                            return (
                              <div
                                key={item.id}
                                className="p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                              >
                                <div className="flex items-start gap-3">
                                  <input
                                    type="checkbox"
                                    checked={item.checked}
                                    onChange={() => handleToggleQa(item)}
                                    className="mt-1 accent-[#0D5C54] w-4 h-4 rounded"
                                  />
                                  <div className="space-y-1">
                                    <div
                                      className={`text-sm font-medium ${
                                        item.checked
                                          ? "line-through text-[#788288]"
                                          : "text-[#13191B]"
                                      }`}
                                    >
                                      {item.label}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                      <span className="text-[#788288]">
                                        {item.category}
                                      </span>
                                      {linked.map((lt) => (
                                        <button
                                          key={lt.id}
                                          type="button"
                                          onClick={() => setOpsSubTab("tickets")}
                                          className="font-mono-tech px-2 py-0.5 rounded bg-white border border-[#13191B]/14 text-[#166088]"
                                        >
                                          {lt.code}
                                        </button>
                                      ))}
                                      {openCnt > 0 && (
                                        <span className="font-semibold text-[#832158]">
                                          Bloqueado por {openCnt} ticket abierto
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setLinkQaModalItem(item)}
                                  className="px-3 py-1.5 text-xs font-medium bg-white border border-[#13191B]/16 btn-asymmetric hover:border-[#832158] shrink-0"
                                >
                                  Enlazar ticket
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </ArchitectPanel>
                  )}

                  {opsSubTab === "tickets" && (
                    <ArchitectPanel rail="top" className="p-6 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#13191B]/12">
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              "Todos",
                              "Soporte / Error",
                              "Cambio / Nuevo módulo",
                            ] as const
                          ).map((k) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setTicketKindFilter(k)}
                              className={`px-3 py-1 text-xs rounded-lg border ${
                                ticketKindFilter === k
                                  ? "bg-[#13191B] text-white"
                                  : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                              }`}
                            >
                              {k}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(
                            [
                              "Todos",
                              "Abierto",
                              "En progreso",
                              "Resuelto",
                            ] as const
                          ).map((st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setTicketStatusFilter(st)}
                              className={`px-3 py-1 text-xs rounded-lg border ${
                                ticketStatusFilter === st
                                  ? "bg-[#832158] text-white"
                                  : "bg-[#F8F9FA] text-[#4B555B] border-[#13191B]/14"
                              }`}
                            >
                              {st}
                            </button>
                          ))}
                        </div>
                      </div>
                      {visibleTickets.length === 0 ? (
                        <p className="text-xs text-[#788288] text-center py-6">
                          Sin tickets para mostrar.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {visibleTickets.map((t) => (
                            <div
                              key={t.id}
                              className="p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-2 text-xs">
                                  <span className="font-mono-tech font-semibold text-[#13191B]">
                                    {t.code}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded font-semibold ${
                                      t.kind === "Soporte / Error"
                                        ? "bg-[#166088]/12 text-[#166088]"
                                        : "bg-[#832158]/12 text-[#832158]"
                                    }`}
                                  >
                                    {t.kind}
                                  </span>
                                  <span className="text-[#788288] tabular-nums">
                                    {t.priority} · {t.date}
                                  </span>
                                  {t.estimatedBs !== undefined && (
                                    <span className="font-display font-semibold text-[#832158] tabular-nums">
                                      Bs. {t.estimatedBs}
                                    </span>
                                  )}
                                </div>
                                <div className="text-sm font-semibold text-[#13191B]">
                                  {t.title}
                                </div>
                              </div>
                              <select
                                value={t.status}
                                onChange={(e) =>
                                  handleTicketStatusChange(
                                    t,
                                    e.target.value as TicketStatus
                                  )
                                }
                                className="px-2.5 py-1.5 text-xs bg-white border border-[#13191B]/16 rounded-lg shrink-0"
                              >
                                <option value="Abierto">Abierto</option>
                                <option value="En progreso">En progreso</option>
                                <option value="Resuelto">Resuelto</option>
                                <option value="Rechazado">Rechazado</option>
                              </select>
                            </div>
                          ))}
                        </div>
                      )}
                    </ArchitectPanel>
                  )}

                  {opsSubTab === "receipts" && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <ArchitectPanel className="p-4">
                          <span className="block text-xs text-[#788288]">
                            Total validado
                          </span>
                          <span className="font-display text-2xl font-semibold text-[#0D5C54] tabular-nums">
                            Bs. {validatedBs}
                          </span>
                        </ArchitectPanel>
                        <ArchitectPanel className="p-4">
                          <span className="block text-xs text-[#788288]">
                            Por verificar
                          </span>
                          <span className="font-display text-2xl font-semibold text-[#832158] tabular-nums">
                            Bs. {pendingBs}
                          </span>
                        </ArchitectPanel>
                      </div>
                      <ArchitectPanel rail="left" className="p-5 space-y-2.5">
                        {activeClient.receipts.length === 0 ? (
                          <p className="text-xs text-[#788288] text-center py-6">
                            Sin comprobantes QR registrados.
                          </p>
                        ) : (
                          activeClient.receipts.map((rec) => (
                            <div
                              key={rec.id}
                              className="p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="space-y-0.5">
                                <div className="text-sm font-semibold text-[#13191B]">
                                  {rec.concept}
                                </div>
                                <div className="text-xs text-[#4B555B] tabular-nums">
                                  Bs. {rec.amountBs} · {rec.bank} ·{" "}
                                  <span className="font-mono-tech">
                                    {rec.reference}
                                  </span>{" "}
                                  · {rec.date}
                                </div>
                                {rec.reviewNotes && (
                                  <div className="text-xs text-[#832158]">
                                    Observación: {rec.reviewNotes}
                                  </div>
                                )}
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setPreviewReceipt(rec)}
                                  className="px-3 py-1.5 text-xs bg-white border border-[#13191B]/16 btn-asymmetric"
                                >
                                  Ver
                                </button>
                                {rec.status !== "Validado" && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setObserveTargetReceipt(rec);
                                        setObserveNote(rec.reviewNotes ?? "");
                                      }}
                                      className="px-3 py-1.5 text-xs font-medium bg-white text-[#832158] border border-[#832158]/25 btn-asymmetric hover:bg-[#832158]/8"
                                    >
                                      Observar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleApproveReceipt(rec)}
                                      className="px-3 py-1.5 text-xs font-semibold bg-[#0D5C54] text-white btn-asymmetric"
                                    >
                                      Aprobar
                                    </button>
                                  </>
                                )}
                                {rec.status === "Validado" && (
                                  <span className="text-xs font-semibold text-[#0D5C54]">
                                    Validado
                                  </span>
                                )}
                              </div>
                            </div>
                          ))
                        )}
                      </ArchitectPanel>
                    </div>
                  )}
                </div>
              );
            })()}

          {/* -------------------------------------------------------------------
              TAB 3: BÓVEDA .ENV (AES-256-GCM EN SERVIDOR)
              ------------------------------------------------------------------- */}
          {dossierTab === "vault" && (
            <ArchitectPanel rail="left" className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#13191B]/12">
                <div>
                  <h2 className="font-display text-lg font-semibold text-[#13191B]">
                    Bóveda .env
                  </h2>
                  <p className="text-xs font-mono-tech text-[#4B555B]">
                    AES-256-GCM · Auditoría en secrets_access_logs
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowImportEnv((v) => !v);
                      setShowAddSecret(false);
                    }}
                    className="px-3.5 py-1.5 text-xs font-medium bg-[#F8F9FA] text-[#166088] border border-[#166088]/25 btn-asymmetric"
                  >
                    + Importar .env
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddSecret((v) => !v);
                      setShowImportEnv(false);
                    }}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
                  >
                    + Agregar secreto
                  </button>
                </div>
              </div>

              {showAddSecret && (
                <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/15 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    value={newSecretKey}
                    onChange={(e) => setNewSecretKey(e.target.value)}
                    placeholder="CLAVE"
                    className="sm:col-span-4 px-3 py-2 text-xs font-mono-tech bg-white border border-[#13191B]/16 rounded-lg"
                  />
                  <input
                    type="password"
                    value={newSecretVal}
                    onChange={(e) => setNewSecretVal(e.target.value)}
                    placeholder="Valor (se cifrará en servidor)"
                    className="sm:col-span-6 px-3 py-2 text-xs font-mono-tech bg-white border border-[#13191B]/16 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleAddSecret}
                    className="sm:col-span-2 py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
                  >
                    Guardar
                  </button>
                </div>
              )}

              {showImportEnv && (
                <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/15 space-y-2">
                  <textarea
                    rows={3}
                    value={importEnvText}
                    onChange={(e) => setImportEnvText(e.target.value)}
                    placeholder="CLAVE=valor"
                    className="w-full px-3 py-2 text-xs font-mono-tech bg-white border border-[#13191B]/16 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={handleImportEnvBlock}
                    className="px-4 py-1.5 text-xs font-semibold bg-[#166088] text-white btn-asymmetric"
                  >
                    Importar bloque cifrado
                  </button>
                </div>
              )}

              {activeClient.secrets.length === 0 ? (
                <p className="text-xs text-[#788288] py-6 text-center">
                  Este cliente aún no tiene variables guardadas en la bóveda.
                </p>
              ) : (
                <div className="divide-y divide-[#13191B]/10">
                  {activeClient.secrets.map((sec) => {
                    const revealedPlain = revealedValues[sec.id];
                    const isRev = revealedPlain !== undefined;
                    const isBusy = loadingSecretId === sec.id;
                    return (
                      <div
                        key={sec.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-tech text-xs font-semibold text-[#13191B]">
                              {sec.key}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                                sec.type === "public"
                                  ? "bg-[#166088]/12 text-[#166088]"
                                  : "bg-[#832158]/12 text-[#832158]"
                              }`}
                            >
                              {sec.type === "public" ? "Pública" : "Secreta"}
                            </span>
                            <span className="text-[11px] text-[#788288] tabular-nums">
                              {sec.updatedAt}
                            </span>
                          </div>
                          <div className="font-mono-tech text-xs text-[#4B555B] break-all mt-0.5">
                            {isRev ? revealedPlain : "••••••••••••"}
                          </div>
                        </div>
                        <div className="flex gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggleRevealSecret(sec.id)}
                            className="px-3 py-1 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg disabled:opacity-50"
                          >
                            {isBusy ? "..." : isRev ? "Ocultar" : "Ver"}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleCopySecret(sec.id)}
                            className="px-3 py-1 text-xs bg-[#13191B] text-white rounded-lg disabled:opacity-50"
                          >
                            Copiar
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </ArchitectPanel>
          )}

          {/* -------------------------------------------------------------------
              TAB 4: RESPALDOS R2, DOCUMENTOS, ACTIVIDAD Y ALERTAS TÉCNICAS
              ------------------------------------------------------------------- */}
          {dossierTab === "backups" && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <ArchitectPanel
                  rail="left"
                  className="lg:col-span-6 p-6 space-y-4"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-[#13191B]/12">
                    <h2 className="font-display text-lg font-semibold text-[#13191B]">
                      Respaldos R2
                    </h2>
                    <button
                      type="button"
                      onClick={handleRegisterManualBackup}
                      className="px-3.5 py-1.5 text-xs font-semibold bg-[#166088] text-white btn-asymmetric"
                    >
                      Respaldo manual
                    </button>
                  </div>
                  {activeClient.backups.length === 0 ? (
                    <p className="text-xs text-[#788288] py-4 text-center">
                      Sin respaldos registrados en client_backups.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {activeClient.backups.map((b) => (
                        <div
                          key={b.id}
                          className="p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-[#13191B] tabular-nums">
                              {b.date}
                            </div>
                            <div className="text-xs text-[#788288] truncate">
                              {b.type} — {b.size}
                            </div>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded text-xs font-semibold shrink-0 ${
                              b.status === "Verificado"
                                ? "bg-[#0D5C54]/12 text-[#0D5C54]"
                                : "bg-[#832158]/12 text-[#832158]"
                            }`}
                          >
                            {b.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </ArchitectPanel>

                <ArchitectPanel
                  rail="top"
                  className="lg:col-span-6 p-6 space-y-4"
                >
                  <h2 className="font-display text-lg font-semibold text-[#13191B] pb-3 border-b border-[#13191B]/12">
                    Documentos Entregables
                  </h2>
                  {activeClient.documents.length === 0 ? (
                    <p className="text-xs text-[#788288] py-4 text-center">
                      Sin documentos cargados en client_delivery_docs.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {activeClient.documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <span className="text-[11px] font-semibold text-[#166088]">
                              {doc.category} · {doc.updatedAt}
                            </span>
                            <div className="text-sm font-semibold text-[#13191B] truncate">
                              {doc.title}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            className="px-3 py-1.5 text-xs font-semibold bg-[#13191B] text-white btn-asymmetric shrink-0"
                          >
                            Vista previa
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </ArchitectPanel>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <ArchitectPanel
                  rail="left"
                  className="lg:col-span-6 p-6 space-y-4"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-[#13191B]/12">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-[#13191B]">
                        Actividad Operativa
                      </h2>
                      <p className="text-xs text-[#4B555B]">
                        Cambios de módulos, versión y ajustes registrados para este cliente.
                      </p>
                    </div>
                    <span className="text-xs font-medium text-[#788288] tabular-nums">
                      {activeClient.activityLogs.length} eventos
                    </span>
                  </div>
                  {activeClient.activityLogs.length === 0 ? (
                    <p className="text-xs text-[#788288] py-4 text-center">
                      Sin movimientos operativos registrados todavía.
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1 custom-scroll">
                      {activeClient.activityLogs.map((log) => (
                        <div
                          key={log.id}
                          className="p-3 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 space-y-1 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#166088]">
                              {ACTIVITY_EVENT_LABELS[log.eventType] ??
                                "Evento operativo"}
                            </span>
                            <span className="text-[11px] tabular-nums text-[#788288]">
                              {log.createdAt}
                            </span>
                          </div>
                          <p className="text-[#13191B]">{log.details}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </ArchitectPanel>

                <ArchitectPanel
                  rail="top"
                  className="lg:col-span-6 p-6 space-y-4"
                >
                  <div className="flex items-center justify-between pb-3 border-b border-[#13191B]/12">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-[#13191B]">
                        Alertas Técnicas
                      </h2>
                      <p className="text-xs text-[#4B555B]">
                        Reportes técnicos recibidos de esta instancia ({activeClient.clientCode}).
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-[#832158] tabular-nums">
                      {activeClient.telemetryAlerts.filter((a) => !a.resolved).length}{" "}
                      abiertas
                    </span>
                  </div>
                  {activeClient.telemetryAlerts.length === 0 ? (
                    <p className="text-xs text-[#0D5C54] py-4 text-center">
                      Sin alertas técnicas pendientes para este cliente.
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1 custom-scroll">
                      {activeClient.telemetryAlerts.map((alert) => {
                        const sevColor =
                          alert.severity === "CRITICAL"
                            ? "text-[#832158] bg-[#832158]/10"
                            : alert.severity === "WARN"
                              ? "text-[#166088] bg-[#166088]/10"
                              : "text-[#0D5C54] bg-[#0D5C54]/10";
                        const sevLabel =
                          alert.severity === "CRITICAL"
                            ? "Crítica"
                            : alert.severity === "WARN"
                              ? "Advertencia"
                              : "Informativa";

                        return (
                          <div
                            key={alert.id}
                            className="p-3 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`px-2 py-0.5 rounded font-semibold ${sevColor}`}
                                >
                                  {sevLabel}
                                </span>
                                {alert.moduleSlug && (
                                  <span className="text-[#4B555B] font-medium">
                                    {alert.moduleSlug}
                                  </span>
                                )}
                                <span className="text-[11px] tabular-nums text-[#788288]">
                                  {alert.createdAt}
                                </span>
                              </div>
                              <p className="text-[#13191B] break-words">
                                {alert.errorMessage}
                              </p>
                            </div>
                            {!alert.resolved ? (
                              <button
                                type="button"
                                onClick={async () => {
                                  const res =
                                    await resolveTelemetryAlertAction(alert.id);
                                  if (res.success) {
                                    notify("Alerta técnica marcada como resuelta");
                                    refreshFromServer();
                                  } else {
                                    notify(res.error);
                                  }
                                }}
                                className="px-3 py-1.5 text-[11px] font-semibold bg-[#0D5C54] text-white btn-asymmetric shrink-0"
                              >
                                Resolver
                              </button>
                            ) : (
                              <span className="text-[11px] font-semibold text-[#0D5C54] shrink-0">
                                Resuelta
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </ArchitectPanel>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL: CONFIRMAR PAUSA KILL-SWITCH */}
      {confirmPauseOpen && activeClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/45 backdrop-blur-sm">
          <div className="bg-[#F2F4F5] border border-[#832158]/35 btn-asymmetric max-w-md w-full p-6 shadow-2xl space-y-4">
            <h3 className="font-display text-xl font-semibold text-[#13191B]">
              ¿Pausar acceso a {activeClient.name}?
            </h3>
            <p className="text-xs text-[#4B555B]">
              Los usuarios verán la pantalla de pausa con el mensaje configurado
              y enlace al portal QR vía{" "}
              <code className="font-mono-tech">/api/license</code>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmPauseOpen(false)}
                className="px-4 py-2 text-xs text-[#4B555B]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={async () => {
                  const msg =
                    draftMessages[activeClient.id] ??
                    activeClient.serviceMessage;
                  const res = await updateKillSwitchAction(activeClient.id, {
                    service_status: "Pausado",
                    suspension_message: msg,
                  });
                  setConfirmPauseOpen(false);
                  if (res.success) {
                    notify(`Acceso pausado para ${activeClient.name}`);
                    refreshFromServer();
                  } else {
                    notify(res.error);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
              >
                Sí, pausar acceso
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REGISTRAR NUEVO CLIENTE */}
      {newClientModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/45 backdrop-blur-sm">
          <form
            onSubmit={handleCreateClient}
            className="bg-[#F2F4F5] border border-[#13191B]/20 btn-asymmetric max-w-xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <h3 className="font-display text-xl font-semibold text-[#13191B]">
              Registrar nuevo cliente
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                type="text"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="Nombre del negocio"
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
              <input
                type="text"
                value={newClientSystemType}
                onChange={(e) => setNewClientSystemType(e.target.value)}
                placeholder="Tipo de sistema"
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
              <input
                type="text"
                value={newClientSector}
                onChange={(e) => setNewClientSector(e.target.value)}
                placeholder="Rubro"
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
              <select
                value={newClientCity}
                onChange={(e) => setNewClientCity(e.target.value)}
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              >
                <option value="La Paz">La Paz</option>
                <option value="Santa Cruz">Santa Cruz</option>
                <option value="Cochabamba">Cochabamba</option>
                <option value="El Alto">El Alto</option>
                <option value="Tarija">Tarija</option>
                <option value="Sucre">Sucre</option>
              </select>
              <input
                type="text"
                value={newClientContact}
                onChange={(e) => setNewClientContact(e.target.value)}
                placeholder="Nombre de contacto"
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
              <input
                type="text"
                value={newClientPhone}
                onChange={(e) => setNewClientPhone(e.target.value)}
                placeholder="WhatsApp (+591 ...)"
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
              <input
                type="text"
                value={newClientDomain}
                onChange={(e) => setNewClientDomain(e.target.value)}
                placeholder="Dominio (opcional)"
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
              <select
                value={newClientStage}
                onChange={(e) =>
                  setNewClientStage(e.target.value as LifecycleStage)
                }
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              >
                {LIFECYCLE_STAGES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={0}
                value={newClientDevTotal}
                onChange={(e) => setNewClientDevTotal(Number(e.target.value))}
                placeholder="Total desarrollo Bs."
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
              <input
                type="number"
                min={0}
                value={newClientDevPaid}
                onChange={(e) => setNewClientDevPaid(Number(e.target.value))}
                placeholder="Pagado Bs."
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
              <select
                value={newClientHosting}
                onChange={(e) =>
                  setNewClientHosting(e.target.value as HostingMode)
                }
                className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              >
                <option value="Con hosting MoopCode">Con hosting MoopCode</option>
                <option value="Hosting propio del cliente">
                  Hosting propio del cliente
                </option>
                <option value="Sin hosting aún">Sin hosting aún</option>
              </select>
              {newClientHosting === "Con hosting MoopCode" && (
                <>
                  <input
                    type="number"
                    min={0}
                    value={newClientHostingFee}
                    onChange={(e) =>
                      setNewClientHostingFee(Number(e.target.value))
                    }
                    placeholder="Tarifa hosting Bs."
                    className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
                  />
                  <input
                    type="date"
                    value={newClientNextDue}
                    onChange={(e) => setNewClientNextDue(e.target.value)}
                    aria-label="Próximo vencimiento de hosting"
                    className="px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
                  />
                </>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-[#13191B]/10">
              <button
                type="button"
                onClick={() => setNewClientModal(false)}
                className="px-4 py-2 text-xs text-[#4B555B]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
              >
                Crear cliente
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: NUEVO TICKET */}
      {newTicketModal && activeClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/45 backdrop-blur-sm">
          <form
            onSubmit={handleCreateTicket}
            className="bg-[#F2F4F5] border border-[#13191B]/20 btn-asymmetric max-w-md w-full p-6 shadow-2xl space-y-3"
          >
            <h3 className="font-display text-lg font-semibold text-[#13191B]">
              Nuevo ticket
            </h3>
            <input
              required
              type="text"
              value={newTicketTitle}
              onChange={(e) => setNewTicketTitle(e.target.value)}
              placeholder="Título"
              className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={newTicketKind}
                onChange={(e) =>
                  setNewTicketKind(e.target.value as TicketKind)
                }
                className="px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              >
                <option value="Soporte / Error">Soporte y errores</option>
                <option value="Cambio / Nuevo módulo">
                  Cambio o nuevo módulo
                </option>
              </select>
              <select
                value={newTicketPriority}
                onChange={(e) =>
                  setNewTicketPriority(e.target.value as TicketPriority)
                }
                className="px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              >
                <option value="Alta">Alta</option>
                <option value="Media">Media</option>
                <option value="Baja">Baja</option>
              </select>
            </div>
            {newTicketKind === "Cambio / Nuevo módulo" && (
              <input
                type="number"
                min={0}
                value={newTicketBs}
                onChange={(e) => setNewTicketBs(e.target.value)}
                placeholder="Costo estimado Bs."
                className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
              />
            )}
            <select
              value={newTicketQaId}
              onChange={(e) => setNewTicketQaId(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
            >
              <option value="">Sin enlace QA</option>
              {activeClient.qaChecklist.map((q) => (
                <option key={q.id} value={q.id}>
                  [{q.category}] {q.label}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewTicketModal(false)}
                className="px-3 py-1.5 text-xs text-[#4B555B]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
              >
                Crear
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ENLAZAR QA */}
      {linkQaModalItem && activeClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/45 backdrop-blur-sm">
          <div className="bg-[#F2F4F5] border border-[#13191B]/20 btn-asymmetric max-w-md w-full p-6 shadow-2xl space-y-3">
            <h3 className="font-display text-base font-semibold text-[#13191B]">
              {linkQaModalItem.label}
            </h3>
            <button
              type="button"
              onClick={() => {
                setNewTicketTitle(linkQaModalItem.label);
                setNewTicketQaId(linkQaModalItem.id);
                setLinkQaModalItem(null);
                setNewTicketModal(true);
              }}
              className="w-full py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
            >
              Crear ticket prellenado
            </button>
            <select
              defaultValue=""
              onChange={async (e) => {
                const ticketId = e.target.value;
                if (!ticketId) return;
                const res = await linkExistingTicketToQaAction(
                  ticketId,
                  linkQaModalItem.id
                );
                setLinkQaModalItem(null);
                if (res.success) {
                  notify("Ticket vinculado al ítem QA");
                  refreshFromServer();
                } else {
                  notify(res.error);
                }
              }}
              className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg"
            >
              <option value="">O vincular a ticket existente...</option>
              {activeClient.tickets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} — {t.title}
                </option>
              ))}
            </select>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setLinkQaModalItem(null)}
                className="text-xs text-[#4B555B]"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: OBSERVAR COMPROBANTE QR */}
      {observeTargetReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/45 backdrop-blur-sm">
          <form
            onSubmit={handleSubmitObserveReceipt}
            className="bg-[#F2F4F5] border border-[#832158]/30 btn-asymmetric max-w-md w-full p-6 shadow-2xl space-y-3"
          >
            <h3 className="font-display text-lg font-semibold text-[#13191B]">
              Observar comprobante QR
            </h3>
            <p className="text-xs text-[#4B555B]">
              {observeTargetReceipt.concept} · Bs.{" "}
              {observeTargetReceipt.amountBs} ({observeTargetReceipt.reference})
            </p>
            <textarea
              required
              rows={3}
              value={observeNote}
              onChange={(e) => setObserveNote(e.target.value)}
              placeholder="Ej. El número de referencia no coincide o la captura está incompleta."
              className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-xl focus:outline-none focus:border-[#832158]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setObserveTargetReceipt(null);
                  setObserveNote("");
                }}
                className="px-3 py-1.5 text-xs text-[#4B555B]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
              >
                Registrar observación
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: VISTA PREVIA COMPROBANTE QR */}
      {previewReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/45 backdrop-blur-sm">
          <div className="bg-[#F2F4F5] border border-[#13191B]/20 btn-asymmetric max-w-sm w-full p-6 shadow-2xl space-y-4 text-center">
            <h3 className="font-display text-lg font-semibold text-[#13191B]">
              {previewReceipt.concept}
            </h3>
            <div className="p-5 rounded-xl bg-[#F8F9FA] border border-dashed border-[#13191B]/20 space-y-1">
              <div className="font-display text-3xl font-semibold text-[#0D5C54] tabular-nums">
                Bs. {previewReceipt.amountBs}
              </div>
              <div className="font-mono-tech text-xs text-[#4B555B]">
                {previewReceipt.reference}
              </div>
              <div className="text-xs text-[#788288]">
                {previewReceipt.bank} · {previewReceipt.date}
              </div>
              {previewReceipt.receiptUrl && (
                <a
                  href={previewReceipt.receiptUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block mt-2 text-xs font-semibold text-[#166088] underline"
                >
                  Abrir adjunto externo
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => setPreviewReceipt(null)}
              className="px-4 py-1.5 text-xs font-semibold bg-[#13191B] text-white btn-asymmetric"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      {/* MODAL: VISTA PREVIA DOCUMENTO */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/45 backdrop-blur-sm">
          <div className="bg-[#F2F4F5] border border-[#13191B]/20 btn-asymmetric max-w-md w-full p-6 shadow-2xl space-y-3">
            <span className="text-xs font-semibold text-[#166088]">
              {previewDoc.category} · v{previewDoc.version}
            </span>
            <h3 className="font-display text-lg font-semibold text-[#13191B]">
              {previewDoc.title}
            </h3>
            <p className="text-sm text-[#4B555B] bg-[#F8F9FA] p-4 rounded-xl border border-[#13191B]/12 whitespace-pre-line">
              {previewDoc.summary}
            </p>
            <div className="flex items-center justify-between gap-2">
              {previewDoc.fileUrl ? (
                <a
                  href={previewDoc.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-[#166088] underline"
                >
                  Descargar archivo
                </a>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                className="px-4 py-1.5 text-xs font-semibold bg-[#13191B] text-white btn-asymmetric"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
