"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Trash2, X } from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { ToastBanner } from "@/core/ui/molecules/ToastBanner";
import {
  AI_CONSUMPTION_PLANS,
  cleanPlainPrice,
  computeEstimatedDaysFromPhases,
  FUTURE_EXPANSION_ITEMS,
  hasSelectedAiModule,
  SCOPE_CHANGE_CLAUSE_LABEL,
  SCOPE_CHANGE_CLAUSE_TEXT,
} from "@/lib/proposalTemplates";
import {
  AI_PLAN_OPTIONS,
  HOSTING_OPTIONS,
  type AiPlanId,
  type CatalogModuleSummary,
  type ChatAction,
  type KnownClientSummary,
  type ModulePriority,
  type ProposalRecord,
} from "../_types";
import {
  computeProposalTotals,
  detectInternalProposalCategory,
  formatHostingPriceText,
  getAiPlanOption,
  getHostingOption,
  normalizePriority,
  resolveProposalHostingRows,
  resolveProposalScopeLists,
} from "../_lib/proposal-helpers";
import {
  createQuoteConversationAction,
  deleteQuoteConversationAction,
  saveQuoteProposalAction,
} from "../actions";

interface QuoterWorkspaceProps {
  initialProposals: ProposalRecord[];
  initialActiveConvId?: string;
  unreadQuotesCount?: number;
  catalogModules: CatalogModuleSummary[];
  knownClients: KnownClientSummary[];
  chatModelName: string;
  audioModelName: string;
  geminiConfigured: boolean;
  pendingMigrationNotice: string | null;
}

interface OptimisticChatEntry {
  id: string;
  time: string;
  rawText: string;
  audioFile: File | null;
  audioMeta?: {
    fileName: string;
    sizeKb: number;
    durationLabel: string;
  };
  status: "sending" | "error";
  errorMessage?: string;
}

let optimisticSeq = 0;

function nextOptimisticEntryId(): string {
  optimisticSeq += 1;
  return `opt-${optimisticSeq}`;
}

function formatLocalNowTime(): string {
  return new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date());
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatNumberedBlockTitle(title: string, index: number): string {
  const cleanTitle = title.replace(/^\d+\.\s*/, "").trim();
  return `${index + 1}. ${cleanTitle || title}`;
}

export function QuoterWorkspace({
  initialProposals,
  initialActiveConvId,
  unreadQuotesCount = 0,
  catalogModules,
  knownClients,
  chatModelName,
  audioModelName,
  geminiConfigured,
  pendingMigrationNotice,
}: QuoterWorkspaceProps) {
  const [conversations, setConversations] =
    useState<ProposalRecord[]>(initialProposals);
  const [activeConvId, setActiveConvId] = useState<string>(() => {
    if (
      initialActiveConvId &&
      initialProposals.some((p) => p.id === initialActiveConvId)
    ) {
      return initialActiveConvId;
    }
    return initialProposals[0]?.id ?? "";
  });

  // Estado de la interfaz
  const [composerText, setComposerText] = useState("");
  const [pendingAudioFile, setPendingAudioFile] = useState<File | null>(null);
  const [pendingAudioDuration, setPendingAudioDuration] = useState<
    string | null
  >(null);
  const [optimisticByConv, setOptimisticByConv] = useState<
    Record<string, OptimisticChatEntry[]>
  >({});
  const [isSending, setIsSending] = useState(false);
  const [sendingMode, setSendingMode] = useState<"text" | "audio" | null>(null);
  const [isCreatingConv, setIsCreatingConv] = useState(false);
  const [syncState, setSyncState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  const [editingChip, setEditingChip] = useState<
    "client" | "sector" | "city" | "hosting" | "aiPlan" | null
  >(null);
  const [chipDraft, setChipDraft] = useState("");
  const [viewerOpen, setViewerOpen] = useState(false);
  const [previewMode, setPreviewMode] = useState<"proposal" | "sql" | "prompt">(
    "proposal"
  );
  const [viewerQuickEditOpen, setViewerQuickEditOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  const memoryBarRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = (msg: string) => {
    setToastMessage(msg);
    setToastVisible(true);
  };

  const activeProposal = useMemo<ProposalRecord | null>(
    () =>
      conversations.find((c) => c.id === activeConvId) ??
      conversations.at(0) ??
      null,
    [conversations, activeConvId]
  );

  const selectedHosting = useMemo(
    () => getHostingOption(activeProposal?.hostingId ?? "vps-50"),
    [activeProposal?.hostingId]
  );

  const selectedAiPlan = useMemo(
    () => getAiPlanOption(activeProposal?.aiPlanId ?? "ai-30"),
    [activeProposal?.aiPlanId]
  );

  const totals = useMemo(
    () => computeProposalTotals(activeProposal?.blocks ?? []),
    [activeProposal?.blocks]
  );

  const { inclusions: allInclusions, exclusions: allExclusions } = useMemo(
    () => resolveProposalScopeLists(activeProposal),
    [activeProposal]
  );

  const hostingRows = useMemo(
    () => (activeProposal ? resolveProposalHostingRows(activeProposal) : []),
    [activeProposal]
  );

  const isSystemProposal = useMemo(() => {
    if (!activeProposal) return true;
    return detectInternalProposalCategory(activeProposal) !== "web";
  }, [activeProposal]);

  const showAiPlans = useMemo(
    () =>
      Boolean(
        activeProposal &&
          (activeProposal.aiEnabled ||
            hasSelectedAiModule(activeProposal.blocks))
      ),
    [activeProposal]
  );

  const computedTimelineLabel = useMemo(
    () =>
      activeProposal
        ? computeEstimatedDaysFromPhases(activeProposal.phases)
        : "",
    [activeProposal]
  );

  const headerContextLine = useMemo(() => {
    const clientNames = knownClients
      .slice(0, 3)
      .map((c) => c.businessName)
      .filter(Boolean);
    const catalogLabel =
      catalogModules.length > 0
        ? `Catálogo activo (${catalogModules.length})`
        : "Catálogo activo";
    return clientNames.length > 0
      ? `${catalogLabel} · ${clientNames.join(" · ")}`
      : catalogLabel;
  }, [catalogModules.length, knownClients]);

  const upcomingCode = useMemo(() => {
    const yearMatch = /\b(20\d{2})\b/.exec(conversations[0]?.date ?? "");
    const year = yearMatch ? yearMatch[1] : "2026";
    return `PROP-${year}-${String(conversations.length + 1).padStart(3, "0")}`;
  }, [conversations]);

  const activeOptimisticMessages =
    optimisticByConv[activeProposal?.id ?? "__draft__"] ?? [];

  const isConversationEmpty =
    (!activeProposal || activeProposal.messages.length === 0) &&
    activeOptimisticMessages.length === 0;

  const existingClientExample = useMemo(() => {
    const names = knownClients
      .slice(0, 2)
      .map((c) => c.businessName)
      .filter(Boolean);
    return names.length > 0
      ? names.join(" o ")
      : "Euroalimentos SRL o América SIS";
  }, [knownClients]);

  const prefillComposer = (template: string) => {
    setComposerText(template);
    requestAnimationFrame(() => {
      const input = composerInputRef.current;
      if (input) {
        input.focus();
        input.setSelectionRange(template.length, template.length);
      }
    });
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setEditingChip(null);
        setViewerOpen(false);
        setHistoryOpen(false);
      }
    };
    const onClickOutside = (e: MouseEvent) => {
      if (
        memoryBarRef.current &&
        !memoryBarRef.current.contains(e.target as Node)
      ) {
        setEditingChip(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onClickOutside);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onClickOutside);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
      abortControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const el = composerInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(el.scrollHeight, 160);
    el.style.height = `${Math.max(44, nextHeight)}px`;
    const needsScroll = el.scrollHeight > 160;
    el.classList.toggle("overflow-y-auto", needsScroll);
    el.classList.toggle("overflow-y-hidden", !needsScroll);
  }, [composerText]);

  const visibleMessageCount =
    (activeProposal?.messages.length ?? 0) + activeOptimisticMessages.length;
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [visibleMessageCount, isSending]);

  const persistProposalToDb = async (
    proposalToSave: ProposalRecord,
    debounceMs = 0
  ) => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const executeSave = async () => {
      setSyncState("saving");
      const result = await saveQuoteProposalAction(proposalToSave);
      if (result.success) {
        setSyncState("saved");
      } else {
        setSyncState("error");
        notify(result.error);
      }
    };

    if (debounceMs > 0) {
      setSyncState("saving");
      saveTimerRef.current = setTimeout(() => {
        void executeSave();
      }, debounceMs);
    } else {
      await executeSave();
    }
  };

  const updateActiveAndPersist = (
    updater: (prev: ProposalRecord) => ProposalRecord,
    options?: { debounceMs?: number }
  ) => {
    if (!activeProposal) return;
    const updated = updater(activeProposal);
    setConversations((prev) =>
      prev.map((c) => (c.id === updated.id ? updated : c))
    );
    void persistProposalToDb(updated, options?.debounceMs ?? 0);
  };

  const copyText = (text: string, msg: string) => {
    if (navigator.clipboard?.writeText) {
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
        /* noop */
      }
      document.body.removeChild(el);
      notify(msg);
    }
  };

  const handleNewConversation = async (): Promise<ProposalRecord | null> => {
    if (isCreatingConv) return null;
    setIsCreatingConv(true);
    setEditingChip(null);
    try {
      const res = await createQuoteConversationAction();
      if (!res.success) {
        notify(res.error);
        return null;
      }
      const created = res.data;
      setConversations((prev) => [created, ...prev]);
      setActiveConvId(created.id);
      setSyncState("saved");
      notify(`Nueva conversación ${created.code} creada`);
      return created;
    } finally {
      setIsCreatingConv(false);
    }
  };

  const handleDeleteConversation = async (quoteId: string) => {
    const res = await deleteQuoteConversationAction(quoteId);
    if (!res.success) {
      notify(res.error);
      return;
    }
    setConversations((prev) => {
      const remaining = prev.filter((item) => item.id !== quoteId);
      if (activeConvId === quoteId) {
        setActiveConvId(remaining[0]?.id ?? "");
      }
      return remaining;
    });
    notify("Conversación eliminada de la base de datos");
  };

  const handleCancelGeneration = () => {
    abortControllerRef.current?.abort();
  };

  // Enviar mensaje o audio real a Gemini (/quoter/api/chat) con Optimistic UI
  const submitToCopilot = async (
    rawText: string,
    attachedAudio?: File | null,
    retryContext?: {
      retryEntryId: string;
      conversationKey: string;
      durationLabel?: string;
    }
  ) => {
    const text = rawText.trim();
    const audioToUse = attachedAudio ?? null;

    if (!text && !audioToUse) return;
    if (isSending) return;

    const nowLabel = formatLocalNowTime();
    const initialConvKey =
      retryContext?.conversationKey ?? activeProposal?.id ?? "__draft__";
    const entryId = retryContext?.retryEntryId ?? nextOptimisticEntryId();
    const durationLabel =
      retryContext?.durationLabel ?? pendingAudioDuration ?? "";

    const optimisticEntry: OptimisticChatEntry = {
      id: entryId,
      time: nowLabel,
      rawText: text,
      audioFile: audioToUse,
      audioMeta: audioToUse
        ? {
            fileName: audioToUse.name || "audio-whatsapp",
            sizeKb: Math.max(1, Math.round(audioToUse.size / 1024)),
            durationLabel:
              durationLabel ||
              `${Math.max(1, Math.round(audioToUse.size / 1024))} KB`,
          }
        : undefined,
      status: "sending",
    };

    // Limpiar composer de inmediato si es envío nuevo (en reintento no borrar lo que esté escribiendo el usuario)
    if (!retryContext) {
      setComposerText("");
      setPendingAudioFile(null);
      setPendingAudioDuration(null);
      if (audioInputRef.current) {
        audioInputRef.current.value = "";
      }
      if (composerInputRef.current) {
        composerInputRef.current.style.height = "auto";
      }
    }

    // Mostrar mensaje optimista al instante antes de esperar al servidor
    setOptimisticByConv((prev) => {
      const existing = prev[initialConvKey] ?? [];
      const existsIdx = existing.findIndex((item) => item.id === entryId);
      const nextList =
        existsIdx >= 0
          ? existing.map((item) => (item.id === entryId ? optimisticEntry : item))
          : [...existing, optimisticEntry];
      return { ...prev, [initialConvKey]: nextList };
    });

    setIsSending(true);
    setSendingMode(audioToUse ? "audio" : "text");

    const markEntryError = (convKey: string, errorText: string) => {
      setOptimisticByConv((prev) => {
        const list = prev[convKey] ?? [];
        return {
          ...prev,
          [convKey]: list.map((item) =>
            item.id === entryId
              ? { ...item, status: "error", errorMessage: errorText }
              : item
          ),
        };
      });
    };

    if (!geminiConfigured) {
      markEntryError(
        initialConvKey,
        "Falta configurar GEMINI_API_KEY en .env.local del servidor."
      );
      setIsSending(false);
      setSendingMode(null);
      notify(
        "Falta GEMINI_API_KEY en .env.local para enviar mensajes al Copiloto IA."
      );
      return;
    }

    let resolvedConv = activeProposal;
    let activeKey = initialConvKey;

    if (!resolvedConv) {
      resolvedConv = await handleNewConversation();
      if (!resolvedConv) {
        markEntryError(activeKey, "No se pudo crear la conversación.");
        setIsSending(false);
        setSendingMode(null);
        return;
      }
      // Mover entrada optimista desde "__draft__" hacia el UUID real recién creado
      const newConvId = resolvedConv.id;
      if (activeKey !== newConvId) {
        setOptimisticByConv((prev) => {
          const draftItems = prev[activeKey] ?? [];
          const moved = draftItems.filter((item) => item.id === entryId);
          const remaining = draftItems.filter((item) => item.id !== entryId);
          return {
            ...prev,
            [activeKey]: remaining,
            [newConvId]: [...(prev[newConvId] ?? []), ...moved],
          };
        });
        activeKey = newConvId;
      }
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      let response: Response;

      if (audioToUse) {
        const formData = new FormData();
        formData.append("quoteId", resolvedConv.id);
        formData.append("audio", audioToUse);
        if (text) {
          formData.append("message", text);
        }
        response = await fetch("/quoter/api/chat", {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });
      } else {
        response = await fetch("/quoter/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            quoteId: resolvedConv.id,
            message: text,
          }),
          signal: controller.signal,
        });
      }

      const payload = (await response.json()) as {
        success?: boolean;
        error?: string;
        proposal?: ProposalRecord;
      };

      if (!response.ok || !payload.success || !payload.proposal) {
        const errMsg =
          payload.error ?? "El Copiloto IA no pudo responder en este momento.";
        markEntryError(activeKey, errMsg);
        notify(errMsg);
        return;
      }

      const updatedProposal = payload.proposal;
      setOptimisticByConv((prev) => ({
        ...prev,
        [activeKey]: (prev[activeKey] ?? []).filter(
          (item) => item.id !== entryId
        ),
      }));
      setConversations((prev) =>
        prev.some((c) => c.id === updatedProposal.id)
          ? prev.map((c) => (c.id === updatedProposal.id ? updatedProposal : c))
          : [updatedProposal, ...prev]
      );
      setActiveConvId(updatedProposal.id);
      setSyncState("saved");
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        markEntryError(activeKey, "Respuesta cancelada por el operador.");
      } else {
        markEntryError(
          activeKey,
          "Error de red comunicando con el Copiloto IA."
        );
        notify("Error de red comunicando con el Copiloto IA.");
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsSending(false);
      setSendingMode(null);
    }
  };

  // Ejecutar botones de acción sugeridos por Gemini
  const handleQuickAction = (action: ChatAction) => {
    if (action.messageText?.trim()) {
      void submitToCopilot(action.messageText);
      return;
    }
    const map: Record<ChatAction["actionType"], string> = {
      add_roles: "Agrega o activa el módulo de Roles y permisos en la propuesta.",
      set_hosting_50: "Cambia el hosting a VPS MoopCode 50 Bs./mes.",
      set_hosting_75: "Cambia el hosting a VPS MoopCode 75 Bs./mes.",
      set_basic_only:
        "Deja activos únicamente los módulos indispensables (versión económica/básica).",
      plain_language:
        "Reescribe las descripciones de los módulos en un lenguaje aún más sencillo para cliente no técnico.",
      add_phases:
        "Detalla y ajusta el cronograma de implementación por fases con entregables claros.",
      add_ai:
        "Agrega el módulo opcional Asistente inteligente (IA) y sugiere un plan de consumo mensual.",
      send_prompt: action.label,
    };
    void submitToCopilot(map[action.actionType]);
  };

  // Alternar módulo IA desde el panel de ajustes rápidos
  const toggleAiModule = (enable: boolean) => {
    if (!activeProposal) return;
    updateActiveAndPersist((prev) => {
      const exists = prev.blocks.some(
        (b) =>
          b.id === "b-ai-assistant" ||
          b.title.toLowerCase().includes("asistente inteligente")
      );
      let nextBlocks = prev.blocks;
      if (enable) {
        nextBlocks = exists
          ? prev.blocks.map((b) =>
              b.id === "b-ai-assistant" ||
              b.title.toLowerCase().includes("asistente inteligente")
                ? { ...b, enabled: true }
                : b
            )
          : [
              ...prev.blocks,
              {
                id: "b-ai-assistant",
                enabled: true,
                priority: "Opcional" as ModulePriority,
                title: "Asistente inteligente / Automatización con IA",
                purpose:
                  "Integración y configuración de automatizaciones o asistente con IA para respuestas rápidas, resúmenes y lectura de datos. (No incluye consumo mensual de IA).",
                priceBs: 500,
                catalogSlug: null,
              },
            ];
      } else {
        nextBlocks = prev.blocks.map((b) =>
          b.id === "b-ai-assistant" ||
          b.title.toLowerCase().includes("asistente inteligente")
            ? { ...b, enabled: false }
            : b
        );
      }
      return { ...prev, aiEnabled: enable, blocks: nextBlocks };
    });
    notify(
      enable
        ? "Módulo Asistente inteligente (IA) activado"
        : "Módulo IA desactivado"
    );
  };

  // Editar un chip de memoria directamente
  const startChipEdit = (
    key: "client" | "sector" | "city" | "hosting" | "aiPlan"
  ) => {
    if (!activeProposal) return;
    if (editingChip === key) {
      setEditingChip(null);
      return;
    }
    setEditingChip(key);
    if (key === "client") setChipDraft(activeProposal.clientName);
    if (key === "sector") setChipDraft(activeProposal.sector);
    if (key === "city") setChipDraft(activeProposal.city);
    if (key === "hosting") setChipDraft(activeProposal.hostingId);
    if (key === "aiPlan") setChipDraft(activeProposal.aiPlanId);
  };

  const saveChipEdit = () => {
    if (!editingChip || !activeProposal) return;
    if (editingChip === "client" && chipDraft.trim()) {
      updateActiveAndPersist((p) => ({ ...p, clientName: chipDraft.trim() }));
      notify("Cliente actualizado en memoria");
    } else if (editingChip === "sector" && chipDraft.trim()) {
      updateActiveAndPersist((p) => ({ ...p, sector: chipDraft.trim() }));
      notify("Rubro actualizado en memoria");
    } else if (editingChip === "city" && chipDraft.trim()) {
      updateActiveAndPersist((p) => ({ ...p, city: chipDraft.trim() }));
      notify("Ciudad actualizada en memoria");
    } else if (editingChip === "hosting") {
      updateActiveAndPersist((p) => ({ ...p, hostingId: chipDraft }));
      notify("Hospedaje actualizado en memoria");
    } else if (editingChip === "aiPlan") {
      updateActiveAndPersist((p) => ({
        ...p,
        aiPlanId: chipDraft as AiPlanId,
      }));
      notify("Plan de IA actualizado");
    }
    setEditingChip(null);
  };

  const handleAudioSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      notify("El audio supera el límite de 20 MB.");
      e.target.value = "";
      return;
    }
    setPendingAudioFile(file);
    setPendingAudioDuration(null);

    const objectUrl = URL.createObjectURL(file);
    const probe = new Audio();
    const cleanup = () => {
      URL.revokeObjectURL(objectUrl);
    };
    probe.addEventListener("loadedmetadata", () => {
      const secs = probe.duration;
      if (Number.isFinite(secs) && secs > 0) {
        const mins = Math.floor(secs / 60);
        const rem = Math.round(secs % 60);
        setPendingAudioDuration(
          `${mins}:${String(rem === 60 ? 0 : rem).padStart(2, "0")}`
        );
      }
      cleanup();
    });
    probe.addEventListener("error", cleanup);
    probe.src = objectUrl;
  };

  const clearPendingAudio = () => {
    setPendingAudioFile(null);
    setPendingAudioDuration(null);
    if (audioInputRef.current) {
      audioInputRef.current.value = "";
    }
  };

  const handlePrintPdf = () => {
    if (!activeProposal) return;
    const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Propuesta ${escapeHtml(activeProposal.code)} — MoopCode</title>
  <style>
    body { font-family: 'DM Sans', system-ui, sans-serif; color: #13191B; margin: 0; padding: 0; line-height: 1.34; font-size: 10.5px; }
    .section { margin-top: 12px; margin-bottom: 8px; break-inside: avoid; page-break-inside: avoid; }
    .section-flow { margin-top: 12px; margin-bottom: 8px; break-inside: auto; page-break-inside: auto; }
    .closing-group { break-inside: avoid; page-break-inside: avoid; }
    .section-title { font-size: 12.2px; font-weight: 700; border-bottom: 1.5px solid #13191B; padding-bottom: 2.5px; margin: 0 0 6px; break-after: avoid; page-break-after: avoid; }
    .section-lead { font-size: 10.4px; color: #374151; margin: 0 0 5px; line-height: 1.34; }
    table { width: 100%; border-collapse: collapse; font-size: 10.4px; line-height: 1.34; border: 1px solid #D5DBE1; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    thead tr { background: #F6F7F9; border-top: 1.8px solid #13191B; border-bottom: 1.3px solid #13191B; }
    th, td { padding: 5.5px 8px; font-size: 10.4px; line-height: 1.34; text-align: left; border-right: 1px solid #E2E6EA; border-bottom: 1px solid #E2E6EA; vertical-align: top; }
    th:last-child, td:last-child { border-right: none; }
    .col-right { text-align: right; white-space: nowrap; }
    .col-nowrap { white-space: nowrap; }
    .badge-ind { color: #0D5C54; font-weight: 600; }
    .badge-opcional { color: #166088; font-weight: 600; }
    .pill-ind { display: inline-block; padding: 1.5px 6.5px; border-radius: 5px; font-size: 9.6px; font-weight: 600; color: #0D5C54; background: rgba(13, 92, 84, 0.1); border: 1px solid rgba(13, 92, 84, 0.22); }
    .pill-opcional { display: inline-block; padding: 1.5px 6.5px; border-radius: 5px; font-size: 9.6px; font-weight: 600; color: #166088; background: rgba(22, 96, 136, 0.1); border: 1px solid rgba(22, 96, 136, 0.22); }
    .module-name { color: #13191B; font-weight: 600; }
    .price-cell { text-align: right; font-weight: 700; white-space: nowrap; }
    .row-rec { background: rgba(131, 33, 88, 0.04); }
    .row-rec td:first-child { border-left: 3px solid #832158; color: #832158; font-weight: 700; }
    .confidence-box { background: #F6F7F9; border: 1px solid #D5DBE1; padding: 7px 10px; font-size: 10px; color: #374151; line-height: 1.36; margin-top: 8px; break-inside: avoid; page-break-inside: avoid; }
    .confidence-box p { margin: 0 0 3px; }
    .confidence-box p:last-child { margin-bottom: 0; }
    ul { margin: 0; padding-left: 14px; }
    li { margin-bottom: 2px; }
    @page { size: A4; margin: 12mm 14mm; }
  </style>
</head>
<body>
  <header style="border-top: 3.5px solid #832158; padding-top: 7px; margin-bottom: 10px; display: flex; justify-content: space-between; break-inside: avoid; page-break-inside: avoid;">
    <div>
      <div style="font-size: 16px; font-weight: 700; color: #832158; letter-spacing: 0.05em;">MOOPCODE</div>
      <div style="font-size: 10.5px; color: #4B555B;">Desarrollo de Software a Medida</div>
    </div>
    <div style="text-align: right; font-size: 10px; color: #4B555B; line-height: 1.4;">
      <div><strong>Propuesta:</strong> ${escapeHtml(activeProposal.code)}</div>
      <div><strong>Fecha:</strong> ${escapeHtml(activeProposal.date)}</div>
      <div><strong>Vigencia:</strong> ${escapeHtml(activeProposal.validity)} calendario</div>
    </div>
  </header>
  <h1 style="font-size: 17.5px; margin: 0 0 4px; break-after: avoid; page-break-after: avoid;">${escapeHtml(activeProposal.projectTitle)}</h1>
  <p style="font-size: 10.8px; color: #4B555B; margin: 0 0 10px;">Cliente: <strong>${escapeHtml(activeProposal.clientName)}</strong> · Contacto: ${escapeHtml(activeProposal.contactName)} · WhatsApp MoopCode: ${escapeHtml(activeProposal.whatsappNumber.replace(/70000000/g, "75857759"))}</p>

  <section class="section">
    <h2 class="section-title">1. Resumen ejecutivo</h2>
    <p class="section-lead">${escapeHtml(activeProposal.executiveSummary)}</p>
  </section>

  <section class="section-flow">
    <h2 class="section-title">2. Desglose modular del sistema</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 24%;">Módulo / Parte</th>
          <th style="width: 15%;">Prioridad</th>
          <th style="width: 47%;">¿Para qué sirve y por qué se usa?</th>
          <th class="col-right" style="width: 14%;">Inversión</th>
        </tr>
      </thead>
      <tbody>
        ${totals.orderedBlocks
          .map((b, idx) => {
            const isOpt = normalizePriority(b.priority) === "Opcional";
            return `<tr>
          <td class="module-name">${escapeHtml(formatNumberedBlockTitle(b.title, idx))}</td>
          <td class="col-nowrap"><span class="${isOpt ? "pill-opcional" : "pill-ind"}">${escapeHtml(isOpt ? "Opcional" : "Indispensable")}</span></td>
          <td>${escapeHtml(b.purpose)}</td>
          <td class="price-cell">${isOpt ? "+ " : ""}${b.priceBs} Bs.</td>
        </tr>`;
          })
          .join("")}
      </tbody>
    </table>
  </section>

  <section class="section">
    <h2 class="section-title">3. Opciones de inversión sugeridas</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 28%;">Opción</th>
          <th style="width: 54%;">¿Qué incluye?</th>
          <th class="col-right" style="width: 18%;">Total (Pago Único)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td class="badge-ind col-nowrap">Básica (Indispensable)</td>
          <td>${escapeHtml(totals.basicDescription)}</td>
          <td class="price-cell">${totals.basic.toLocaleString("es-BO")} Bs.</td>
        </tr>
        <tr class="row-rec">
          <td class="col-nowrap">Recomendada</td>
          <td>${escapeHtml(totals.recommendedDescription)}</td>
          <td class="price-cell">${totals.recommended.toLocaleString("es-BO")} Bs.</td>
        </tr>
        <tr>
          <td class="badge-opcional col-nowrap">Completa</td>
          <td>${escapeHtml(totals.completeDescription)}</td>
          <td class="price-cell">${totals.complete.toLocaleString("es-BO")} Bs.</td>
        </tr>
      </tbody>
    </table>
  </section>

  <section class="section">
    <h2 class="section-title">4. Cronograma de implementación por fases (${escapeHtml(computedTimelineLabel)})</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 24%;">Fase</th>
          <th style="width: 56%;">¿Qué se entrega en esta etapa?</th>
          <th style="width: 20%;">Duración Referencial</th>
        </tr>
      </thead>
      <tbody>
        ${activeProposal.phases
          .map(
            (ph) => `<tr>
          <td class="module-name">${escapeHtml(ph.name)}</td>
          <td>${escapeHtml(ph.deliverable)}</td>
          <td class="col-nowrap">${escapeHtml(ph.duration)}</td>
        </tr>`
          )
          .join("")}
      </tbody>
    </table>
  </section>

  <section class="section">
    <h2 class="section-title">5. Alcance incluido y exclusiones</h2>
    <table>
      <thead>
        <tr>
          <th style="width: 50%;">Sí incluye esta propuesta</th>
          <th style="width: 50%;">No incluye (se coordina aparte)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <ul>${allInclusions.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
          </td>
          <td>
            <ul>${allExclusions.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>
          </td>
        </tr>
      </tbody>
    </table>
  </section>

  <section class="section">
    <h2 class="section-title">6. ${showAiPlans ? "Alternativas de hospedaje en línea y planes de consumo de IA" : "Alternativas de hospedaje en línea"}</h2>
    <p class="section-lead">El desarrollo del proyecto se abona por única vez. Para la disponibilidad diaria en internet se ofrecen las siguientes modalidades:</p>
    <table>
      <thead>
        <tr>
          <th style="width: 30%;">Modalidad</th>
          <th style="width: 44%;">¿Cómo funciona?</th>
          <th class="col-right" style="width: 26%;">Mensual / Anual</th>
        </tr>
      </thead>
      <tbody>
        ${hostingRows
          .map(
            (row, idx) => `<tr>
          <td class="${idx === 0 ? "badge-opcional" : "module-name"} col-nowrap">${escapeHtml(cleanPlainPrice(row.label))}</td>
          <td>${escapeHtml(cleanPlainPrice(row.detail))}</td>
          <td class="price-cell">${escapeHtml(cleanPlainPrice(row.monthlyText))}</td>
        </tr>`
          )
          .join("")}
      </tbody>
    </table>
    ${
      showAiPlans
        ? `<p class="section-lead" style="margin-top: 12px;">El consumo mensual del <strong>Asistente inteligente / Automatización con IA</strong> se gestiona por separado del desarrollo único bajo cualquiera de estos planes:</p>
    <table>
      <thead>
        <tr>
          <th style="width: 32%;">Plan de consumo IA</th>
          <th style="width: 46%;">Uso referencial</th>
          <th class="col-right" style="width: 22%;">Mensualidad</th>
        </tr>
      </thead>
      <tbody>
        ${AI_CONSUMPTION_PLANS.map(
          (plan, idx) => `<tr>
          <td class="${idx < 3 ? "badge-opcional" : "module-name"} col-nowrap">${escapeHtml(cleanPlainPrice(plan.label))}</td>
          <td>${escapeHtml(cleanPlainPrice(plan.detail))}</td>
          <td class="price-cell">${escapeHtml(cleanPlainPrice(plan.monthlyText))}</td>
        </tr>`
        ).join("")}
      </tbody>
    </table>`
        : ""
    }
  </section>

  <div class="closing-group">
  <section class="section">
    <h2 class="section-title">7. ${isSystemProposal ? "Expansión futura, garantía y soporte" : "Garantía, soporte y forma de pago"}</h2>
    ${
      isSystemProposal
        ? `<table>
      <thead>
        <tr>
          <th style="width: 50%;">Cotización de nuevos flujos a futuro (referencial)</th>
          <th style="width: 50%;">Garantía y soporte posterior</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <ul>
              ${FUTURE_EXPANSION_ITEMS.map(
                (item) =>
                  `<li><strong>${escapeHtml(item.label)}</strong> ${escapeHtml(item.detail)}</li>`
              ).join("")}
            </ul>
          </td>
          <td>
            <ul>
              <li><strong>Garantía total de 3 meses (0 Bs.):</strong> corrección gratuita de cualquier error de código entregado.</li>
              <li><strong>Ajustes visuales post-garantía:</strong> desde 70 a 100 Bs.</li>
              <li><strong>Ajustes de lógica post-garantía:</strong> desde 150 a 250 Bs.</li>
              <li><strong>${escapeHtml(SCOPE_CHANGE_CLAUSE_LABEL)}</strong> ${escapeHtml(SCOPE_CHANGE_CLAUSE_TEXT)}</li>
              <li><strong>Forma de pago:</strong> 50% de anticipo al iniciar y 50% contra entrega revisada.</li>
            </ul>
          </td>
        </tr>
      </tbody>
    </table>`
        : `<div class="confidence-box" style="margin-top: 0;">
      <ul>
        <li><strong>Garantía total de 3 meses (0 Bs.):</strong> corrección gratuita de cualquier error de código entregado.</li>
        <li><strong>Ajustes visuales post-garantía:</strong> desde 70 a 100 Bs.</li>
        <li><strong>Ajustes de lógica post-garantía:</strong> desde 150 a 250 Bs.</li>
        <li><strong>${escapeHtml(SCOPE_CHANGE_CLAUSE_LABEL)}</strong> ${escapeHtml(SCOPE_CHANGE_CLAUSE_TEXT)}</li>
        <li><strong>Forma de pago:</strong> 50% de anticipo al iniciar y 50% contra entrega revisada.</li>
      </ul>
    </div>`
    }
  </section>

  <footer style="margin-top: 12px; padding-top: 6px; border-top: 1px solid #D5DBE1; display: flex; justify-content: space-between; font-size: 9.5px; color: #788288; break-before: avoid; page-break-before: avoid; break-inside: avoid; page-break-inside: avoid;">
    <span>MoopCode — Propuesta Técnica y Comercial</span>
    <span>${escapeHtml(activeProposal.code)}</span>
  </footer>
  </div>
</body>
</html>`;

    const printWin = window.open("", "_blank", "width=900,height=700");
    if (printWin) {
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.focus();
      setTimeout(() => printWin.print(), 250);
    } else {
      window.print();
    }
  };

  return (
    <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-4 h-[100dvh] max-h-[100dvh] overflow-hidden print:h-auto print:max-h-none print:overflow-visible relative">
      <ToastBanner
        message={toastMessage}
        visible={toastVisible}
        onClose={() => setToastVisible(false)}
      />

      <div className="print-hidden max-w-4xl mx-auto w-full flex flex-col h-[calc(100dvh-2rem)] max-h-[100dvh] overflow-hidden">
        {/* Cabecera fija */}
        <header className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4 border-b border-[#13191B]/15">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#13191B]">
            Cotizador IA
          </h1>
          <p className="text-xs sm:text-sm text-[#4B555B] mt-0.5">
            Conversa los detalles del proyecto o adjunta audios de WhatsApp para armar la propuesta.
          </p>
          <p
            title={`Motores configurados · Propuesta: ${chatModelName} · Audio: ${audioModelName}`}
            className="text-[11px] text-[#788288] mt-1 tabular-nums"
          >
            {headerContextLine}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/clients?tab=quotes"
            className="px-3.5 py-2 text-xs font-semibold bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/16 btn-asymmetric hover:border-[#832158] hover:text-[#832158] inline-flex items-center gap-1.5"
          >
            <span>Cotizaciones recibidas</span>
            {unreadQuotesCount > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded-full bg-[#832158] text-white tabular-nums leading-none">
                {unreadQuotesCount}
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            className="px-3.5 py-2 text-xs font-medium bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/16 btn-asymmetric hover:border-[#832158]"
          >
            Conversaciones ({conversations.length})
          </button>
          <button
            type="button"
            onClick={() => void handleNewConversation()}
            disabled={isCreatingConv}
            className="px-3.5 py-2 text-xs font-medium bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/16 btn-asymmetric hover:border-[#166088] disabled:opacity-50"
          >
            {isCreatingConv ? "Creando..." : "+ Nueva charla"}
          </button>
          {activeProposal && (
            <button
              type="button"
              onClick={() => {
                setPreviewMode("proposal");
                setViewerOpen(true);
              }}
              className="px-4 py-2 text-xs font-semibold bg-[#832158] text-white btn-asymmetric hover:opacity-95 shadow-sm tabular-nums"
            >
              Ver propuesta · Bs. {totals.recommended.toLocaleString("es-BO")}
            </button>
          )}
        </div>
      </header>

      {/* Avisos de configuración o migración si aplican */}
      {(pendingMigrationNotice || !geminiConfigured) && (
        <div className="shrink-0 mb-3 space-y-2">
          {pendingMigrationNotice && (
            <div className="px-4 py-2.5 rounded-xl border border-[#832158]/30 bg-[#832158]/[0.06] text-xs text-[#832158] font-medium">
              {pendingMigrationNotice}
            </div>
          )}
          {!geminiConfigured && (
            <div className="px-4 py-2.5 rounded-xl border border-[#166088]/30 bg-[#166088]/[0.07] text-xs text-[#166088] font-medium">
              GEMINI_API_KEY no está configurada en .env.local del servidor. Puedes revisar o editar propuestas existentes, y una vez configures la clave el Copiloto IA responderá en vivo.
            </div>
          )}
        </div>
      )}

      {/* Contenedor principal de charla enfocada */}
      <main className="flex-1 min-h-0 flex flex-col">
        <ArchitectPanel
          rail="left"
          as="section"
          className="flex-1 min-h-0 overflow-hidden flex flex-col"
        >
          {/* Franja compacta fija de memoria ("Datos guardados") */}
          {activeProposal ? (
            <div
              ref={memoryBarRef}
              className="shrink-0 relative z-20 px-5 sm:px-6 py-3.5 border-b border-[#13191B]/12 bg-[#F8F9FA]/75 space-y-2.5"
            >
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#788288]">
                <span className="flex items-center gap-2">
                  <span>Datos guardados</span>
                  {syncState === "saving" && (
                    <span className="text-[#166088] font-normal">
                      Guardando en Supabase...
                    </span>
                  )}
                  {syncState === "saved" && (
                    <span className="text-[#0D5C54] font-normal">
                      Sincronizado
                    </span>
                  )}
                  {syncState === "error" && (
                    <span className="text-[#832158] font-normal">
                      Sin guardar
                    </span>
                  )}
                </span>
                <span className="text-[#166088] tabular-nums">
                  {activeProposal.code}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Chip Cliente */}
                <div className="relative">
                  {editingChip === "client" ? (
                    <div className="popover-in inline-flex items-center gap-1.5 bg-white border border-[#832158] rounded-xl px-2.5 py-1 shadow-sm">
                      <input
                        autoFocus
                        type="text"
                        value={chipDraft}
                        onChange={(e) => setChipDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveChipEdit();
                        }}
                        className="text-xs text-[#13191B] w-32 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={saveChipEdit}
                        className="text-[11px] font-semibold text-[#0D5C54]"
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingChip(null)}
                        className="text-xs text-[#788288] hover:text-[#13191B] px-0.5"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startChipEdit("client")}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-xl bg-white border border-[#13191B]/14 text-[#13191B] hover:border-[#832158] transition-colors"
                    >
                      <span className="text-[#788288]">Cliente:</span>
                      <span className="font-medium">
                        {activeProposal.clientName}
                      </span>
                    </button>
                  )}
                </div>

                {/* Chip Rubro */}
                <div className="relative">
                  {editingChip === "sector" ? (
                    <div className="popover-in inline-flex items-center gap-1.5 bg-white border border-[#832158] rounded-xl px-2.5 py-1 shadow-sm">
                      <input
                        autoFocus
                        type="text"
                        value={chipDraft}
                        onChange={(e) => setChipDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveChipEdit();
                        }}
                        className="text-xs text-[#13191B] w-32 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={saveChipEdit}
                        className="text-[11px] font-semibold text-[#0D5C54]"
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingChip(null)}
                        className="text-xs text-[#788288] hover:text-[#13191B] px-0.5"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startChipEdit("sector")}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-xl bg-white border border-[#13191B]/14 text-[#13191B] hover:border-[#832158] transition-colors"
                    >
                      <span className="text-[#788288]">Rubro:</span>
                      <span className="font-medium">
                        {activeProposal.sector}
                      </span>
                    </button>
                  )}
                </div>

                {/* Chip Ciudad */}
                <div className="relative">
                  {editingChip === "city" ? (
                    <div className="popover-in inline-flex items-center gap-1.5 bg-white border border-[#832158] rounded-xl px-2.5 py-1 shadow-sm">
                      <input
                        autoFocus
                        type="text"
                        value={chipDraft}
                        onChange={(e) => setChipDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveChipEdit();
                        }}
                        className="text-xs text-[#13191B] w-24 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={saveChipEdit}
                        className="text-[11px] font-semibold text-[#0D5C54]"
                      >
                        Guardar
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingChip(null)}
                        className="text-xs text-[#788288] hover:text-[#13191B] px-0.5"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startChipEdit("city")}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-xl bg-white border border-[#13191B]/14 text-[#13191B] hover:border-[#832158] transition-colors"
                    >
                      <span className="text-[#788288]">Ciudad:</span>
                      <span className="font-medium">{activeProposal.city}</span>
                    </button>
                  )}
                </div>

                {/* Chip Hosting con popover custom */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => startChipEdit("hosting")}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-xl bg-white border transition-colors ${
                      editingChip === "hosting"
                        ? "border-[#832158]"
                        : "border-[#166088]/25 hover:border-[#832158]"
                    }`}
                  >
                    <span className="text-[#166088] font-medium">
                      {selectedHosting.short}
                    </span>
                  </button>

                  {editingChip === "hosting" && (
                    <div className="popover-in absolute left-0 mt-2 w-72 bg-white shadow-lg border border-[#13191B]/14 rounded-xl p-1.5 z-30 space-y-1">
                      {HOSTING_OPTIONS.map((opt) => {
                        const isSel = opt.id === activeProposal.hostingId;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              updateActiveAndPersist((p) => ({
                                ...p,
                                hostingId: opt.id,
                                hostingOptions: undefined,
                              }));
                              setEditingChip(null);
                              notify(`Hospedaje cambiado a ${opt.short}`);
                            }}
                            className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex flex-col gap-0.5 ${
                              isSel
                                ? "bg-[#832158]/[0.06] border border-[#832158]/25"
                                : "hover:bg-[#F8F9FA] border border-transparent"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#13191B] flex items-center gap-1.5">
                                {isSel && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#832158]" />
                                )}
                                {opt.label.split("—")[0].trim()}
                              </span>
                              <span className="font-display text-[11px] font-semibold tabular-nums text-[#832158] shrink-0">
                                {formatHostingPriceText(opt)}
                              </span>
                            </div>
                            <span className="text-[11px] text-[#4B555B] leading-snug">
                              {opt.note}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Chip Plan IA con popover custom (solo si está activo) */}
                {activeProposal.aiEnabled && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => startChipEdit("aiPlan")}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-xl bg-white border transition-colors ${
                        editingChip === "aiPlan"
                          ? "border-[#832158]"
                          : "border-[#832158]/25 hover:border-[#832158]"
                      }`}
                    >
                      <span className="text-[#832158] font-medium">
                        {selectedAiPlan.short}
                      </span>
                    </button>

                    {editingChip === "aiPlan" && (
                      <div className="popover-in absolute left-0 mt-2 w-72 bg-white shadow-lg border border-[#13191B]/14 rounded-xl p-1.5 z-30 space-y-1">
                        {AI_PLAN_OPTIONS.map((opt) => {
                          const isSel = opt.id === activeProposal.aiPlanId;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                updateActiveAndPersist((p) => ({
                                  ...p,
                                  aiPlanId: opt.id,
                                }));
                                setEditingChip(null);
                                notify(`Plan de IA cambiado a ${opt.label}`);
                              }}
                              className={`w-full text-left px-3 py-2 rounded-lg transition-colors flex flex-col gap-0.5 ${
                                isSel
                                  ? "bg-[#832158]/[0.06] border border-[#832158]/25"
                                  : "hover:bg-[#F8F9FA] border border-transparent"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-[#13191B] flex items-center gap-1.5">
                                  {isSel && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#832158]" />
                                  )}
                                  {opt.label.split("—")[0].trim()}
                                </span>
                                <span className="font-display text-xs font-semibold tabular-nums text-[#832158]">
                                  {opt.feeBs} Bs./mes
                                </span>
                              </div>
                              <span className="text-[11px] text-[#4B555B] leading-snug">
                                {opt.note}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* Chip Módulos activos */}
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-xl bg-[#0D5C54]/10 text-[#0D5C54] font-medium tabular-nums">
                  {totals.activeCount} módulos activos
                </span>

                {/* Chip Total (abre el visor A4) */}
                <button
                  type="button"
                  onClick={() => {
                    setPreviewMode("proposal");
                    setViewerOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-xl bg-[#832158] text-white font-display font-semibold tabular-nums hover:opacity-95"
                >
                  Total: Bs. {totals.recommended.toLocaleString("es-BO")}
                </button>
              </div>
            </div>
          ) : (
            <div className="shrink-0 px-5 sm:px-6 py-3.5 border-b border-[#13191B]/12 bg-[#F8F9FA]/75 flex items-center justify-between">
              <span className="text-xs font-semibold text-[#4B555B]">
                Nueva propuesta en blanco
              </span>
              <span className="font-mono-tech text-xs text-[#166088] font-medium tabular-nums">
                {upcomingCode}
              </span>
            </div>
          )}

          {/* Hilo de conversación con scroll independiente */}
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain custom-scroll px-4 sm:px-6 py-5 space-y-4">
            {isConversationEmpty ? (
              <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-center px-6 space-y-4">
                <div className="w-[72px] h-[72px] bg-[#F8F9FA] border border-[#13191B]/14 rounded-[18px_4px_18px_4px] flex items-center justify-center shadow-sm">
                  <svg
                    width="44"
                    height="44"
                    viewBox="0 0 44 44"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                  >
                    <path
                      d="M10.5 6H27L33.5 12.5V38H10.5V6Z"
                      stroke="#13191B"
                      strokeWidth={1.4}
                      strokeLinejoin="round"
                    />
                    <path
                      d="M27 6V12.5H33.5"
                      stroke="#13191B"
                      strokeWidth={1.4}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M16.5 10.5L18.7 12.7L16.5 14.9L14.3 12.7L16.5 10.5Z"
                      fill="#832158"
                      stroke="#832158"
                      strokeWidth={1.4}
                      strokeLinejoin="round"
                    />
                    <line
                      x1="21"
                      y1="12.7"
                      x2="24.5"
                      y2="12.7"
                      stroke="#13191B"
                      strokeWidth={1.4}
                      strokeLinecap="round"
                    />
                    <line
                      x1="14.5"
                      y1="17.5"
                      x2="29.5"
                      y2="17.5"
                      stroke="#13191B"
                      strokeWidth={1.4}
                      strokeLinecap="round"
                    />
                    <rect
                      x="14.5"
                      y="21"
                      width="15"
                      height="12"
                      rx="1"
                      stroke="#13191B"
                      strokeWidth={1.4}
                    />
                    <line
                      x1="14.5"
                      y1="25"
                      x2="29.5"
                      y2="25"
                      stroke="#13191B"
                      strokeWidth={1.4}
                    />
                    <line
                      x1="14.5"
                      y1="29"
                      x2="29.5"
                      y2="29"
                      stroke="#13191B"
                      strokeWidth={1.4}
                    />
                    <line
                      x1="23.5"
                      y1="21"
                      x2="23.5"
                      y2="33"
                      stroke="#13191B"
                      strokeWidth={1.4}
                    />
                  </svg>
                </div>
                <div className="space-y-1.5 max-w-md">
                  <h2 className="font-display text-xl font-semibold text-[#13191B]">
                    Describe el proyecto o sube un audio
                  </h2>
                  <p className="text-xs text-[#4B555B] leading-relaxed">
                    Indica el rubro y qué necesita resolver el negocio, o adjunta una nota de voz de WhatsApp para estructurar el alcance en Bolivianos.
                  </p>
                </div>
              </div>
            ) : (
              <>
                {(activeProposal?.messages ?? []).map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.sender === "operator" ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        msg.sender === "operator"
                          ? "bg-[#13191B] text-[#F8F9FA]"
                          : "bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/12"
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.text}</p>

                      {/* Vista de transcripción resumida en el hilo */}
                      {msg.audioSummary && (
                        <div className="mt-3 p-3 rounded-xl bg-white/95 text-[#13191B] border border-[#166088]/25 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#13191B]/10">
                            <span className="font-semibold text-[#166088]">
                              Resumen de audio · {msg.audioSummary.fileName}
                            </span>
                            <span className="text-[11px] text-[#4B555B]">
                              {msg.audioSummary.detectedClient} ({msg.audioSummary.detectedSector})
                            </span>
                          </div>
                          <p className="text-[#374151] leading-relaxed">
                            {msg.audioSummary.transcriptExcerpt}
                          </p>
                          {msg.audioSummary.needs.length > 0 && (
                            <div>
                              <span className="font-semibold text-[#0D5C54]">
                                Necesidades clave:{" "}
                              </span>
                              <span className="text-[#4B555B]">
                                {msg.audioSummary.needs.join(" · ")}
                              </span>
                            </div>
                          )}
                          {msg.audioSummary.painPoints.length > 0 && (
                            <div>
                              <span className="font-semibold text-[#832158]">
                                Dolores actuales:{" "}
                              </span>
                              <span className="text-[#4B555B]">
                                {msg.audioSummary.painPoints.join(" · ")}
                              </span>
                            </div>
                          )}
                          {msg.audioSummary.openQuestions.length > 0 && (
                            <div>
                              <span className="font-semibold text-[#166088]">
                                Dudas por aclarar:{" "}
                              </span>
                              <span className="text-[#4B555B]">
                                {msg.audioSummary.openQuestions.join(" · ")}
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {msg.memoryNote && (
                        <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-[#0D5C54]/10 text-[#0D5C54] text-xs font-medium">
                          {msg.memoryNote}
                        </div>
                      )}
                      {msg.actions && msg.actions.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {msg.actions.map((act) => (
                            <button
                              key={act.id}
                              type="button"
                              disabled={isSending}
                              onClick={() => handleQuickAction(act)}
                              className="px-2.5 py-1 text-xs font-medium rounded-lg bg-white text-[#13191B] border border-[#13191B]/16 hover:border-[#832158] hover:text-[#832158] transition-colors disabled:opacity-50"
                            >
                              {act.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] text-[#788288] mt-1 px-1 tabular-nums">
                      {msg.time}
                    </span>
                  </div>
                ))}

                {/* Burbujas optimistas (pendientes o con error/cancelación) */}
                {activeOptimisticMessages.map((entry) => (
                  <div key={entry.id} className="flex flex-col items-end">
                    <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed bg-[#13191B] text-[#F8F9FA]">
                      {entry.audioMeta && (
                        <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs">
                          <svg
                            width="18"
                            height="16"
                            viewBox="0 0 18 16"
                            fill="none"
                            xmlns="http://www.w3.org/2000/svg"
                            aria-hidden="true"
                            className="shrink-0 text-[#F8F9FA]"
                          >
                            <line x1="2" y1="5" x2="2" y2="11" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
                            <line x1="5.5" y1="2.5" x2="5.5" y2="13.5" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
                            <line x1="9" y1="4" x2="9" y2="12" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
                            <line x1="12.5" y1="1.5" x2="12.5" y2="14.5" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
                            <line x1="16" y1="5.5" x2="16" y2="10.5" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" />
                          </svg>
                          <span className="font-medium truncate">
                            {entry.audioMeta.fileName}
                          </span>
                          <span className="text-[11px] text-white/75 tabular-nums shrink-0">
                            · {entry.audioMeta.durationLabel}
                          </span>
                        </div>
                      )}
                      {entry.rawText && (
                        <p
                          className={`whitespace-pre-line ${
                            entry.audioMeta ? "mt-2" : ""
                          }`}
                        >
                          {entry.rawText}
                        </p>
                      )}
                    </div>

                    <div className="mt-1 px-1 flex items-center gap-2 text-[10px]">
                      <span className="text-[#788288] tabular-nums">
                        {entry.time}
                      </span>
                      {entry.status === "error" && (
                        <>
                          <span
                            title={entry.errorMessage}
                            className="text-[#832158] font-medium"
                          >
                            Error al responder
                          </span>
                          <button
                            type="button"
                            disabled={isSending}
                            onClick={() =>
                              void submitToCopilot(
                                entry.rawText,
                                entry.audioFile,
                                {
                                  retryEntryId: entry.id,
                                  conversationKey:
                                    activeProposal?.id ?? "__draft__",
                                  durationLabel: entry.audioMeta?.durationLabel,
                                }
                              )
                            }
                            className="px-2 py-0.5 rounded-md bg-[#832158]/10 text-[#832158] font-semibold hover:bg-[#832158] hover:text-white transition-colors disabled:opacity-50"
                          >
                            Reintentar
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </>
            )}

            {/* Indicador editorial de respuesta en vivo con Cancelar */}
            {isSending && (
              <div className="flex flex-col items-start">
                <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/14 flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1 shrink-0" aria-hidden="true">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#832158] animate-pulse" />
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[#832158] animate-pulse"
                      style={{ animationDelay: "180ms" }}
                    />
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-[#832158] animate-pulse"
                      style={{ animationDelay: "360ms" }}
                    />
                  </span>
                  <span className="text-xs font-medium text-[#4B555B]">
                    {sendingMode === "audio"
                      ? "Escuchando audio del cliente..."
                      : "Analizando proyecto y armando módulos..."}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelGeneration}
                    className="ml-1 px-2 py-0.5 text-[11px] font-medium text-[#832158] border border-[#832158]/25 rounded-md hover:bg-[#832158]/10 transition-colors"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Composer inferior fijo */}
          <div className="shrink-0 px-4 sm:px-6 py-3.5 border-t border-[#13191B]/12 bg-[#F8F9FA]/80 space-y-2.5">
            {isConversationEmpty ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() =>
                    prefillComposer(
                      "Necesito cotizar un sistema web desde cero para un negocio de [rubro] en [ciudad]. Lo principal que debe resolver es: "
                    )
                  }
                  className="text-left px-3.5 py-2.5 bg-white border border-[#13191B]/14 hover:border-[#832158] rounded-[14px_4px_14px_4px] transition-colors group disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-[#13191B] group-hover:text-[#832158]">
                    Cotizar sistema web desde cero
                  </div>
                  <div className="text-[11px] text-[#4B555B] mt-0.5 truncate">
                    Indica rubro, ciudad y flujo principal
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isSending}
                  onClick={() =>
                    prefillComposer(
                      `Quiero armar una propuesta para el cliente existente ${knownClients[0]?.businessName ?? "Euroalimentos SRL"}: `
                    )
                  }
                  className="text-left px-3.5 py-2.5 bg-white border border-[#13191B]/14 hover:border-[#832158] rounded-[14px_4px_14px_4px] transition-colors group disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-[#13191B] group-hover:text-[#832158]">
                    Armar propuesta para un cliente existente
                  </div>
                  <div className="text-[11px] text-[#4B555B] mt-0.5 truncate">
                    Ej. {existingClientExample}
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => audioInputRef.current?.click()}
                  className="text-left px-3.5 py-2.5 bg-white border border-[#166088]/25 hover:border-[#832158] rounded-[14px_4px_14px_4px] transition-colors group disabled:opacity-50"
                >
                  <div className="text-xs font-semibold text-[#166088] group-hover:text-[#832158]">
                    Subir audio de WhatsApp de un cliente
                  </div>
                  <div className="text-[11px] text-[#4B555B] mt-0.5 truncate">
                    Admite .ogg, .mp3, .m4a o .wav
                  </div>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
                {[
                  "Agrega IA",
                  "Pon hosting 75",
                  "Armar versión económica",
                  "Explicar sin palabras técnicas",
                  "Pon plan IA de 50",
                  "Ajusta para uso en celular",
                ].map((shortcut) => (
                  <button
                    key={shortcut}
                    type="button"
                    disabled={isSending}
                    onClick={() => void submitToCopilot(shortcut)}
                    className="px-2.5 py-1 text-[11px] font-medium whitespace-nowrap rounded-lg bg-white text-[#4B555B] border border-[#13191B]/14 hover:border-[#832158] hover:text-[#832158] transition-colors shrink-0 disabled:opacity-50"
                  >
                    {shortcut}
                  </button>
                ))}
              </div>
            )}

            {pendingAudioFile && (
              <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[#166088]/[0.08] border border-[#166088]/25 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-2 h-2 rounded-full bg-[#166088] shrink-0" />
                  <span className="font-medium text-[#13191B] truncate">
                    Audio adjunto: {pendingAudioFile.name}
                  </span>
                  <span className="text-[11px] text-[#4B555B] tabular-nums shrink-0">
                    {pendingAudioDuration
                      ? `(${pendingAudioDuration} · ${(pendingAudioFile.size / 1024).toFixed(0)} KB)`
                      : `(${(pendingAudioFile.size / 1024).toFixed(0)} KB)`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={clearPendingAudio}
                  className="text-[#4B555B] hover:text-[#832158] p-0.5 shrink-0"
                  title="Quitar audio"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitToCopilot(composerText, pendingAudioFile);
              }}
              className="flex items-end gap-2"
            >
              <input
                ref={audioInputRef}
                type="file"
                accept=".ogg,.mp3,.m4a,.wav,.webm,.aac,.opus,audio/*"
                onChange={handleAudioSelected}
                className="hidden"
              />
              <button
                type="button"
                disabled={isSending}
                onClick={() => audioInputRef.current?.click()}
                title="Adjuntar nota de voz de WhatsApp (.ogg, .mp3, .m4a, .wav)"
                className={`inline-flex items-center justify-center gap-1.5 h-[44px] px-3 rounded-xl border text-xs font-medium transition-colors shrink-0 ${
                  pendingAudioFile
                    ? "bg-[#166088] text-white border-[#166088]"
                    : "bg-white text-[#13191B] border-[#13191B]/18 hover:border-[#832158] hover:text-[#832158]"
                } disabled:opacity-50`}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <rect x="9" y="2.5" width="6" height="11" rx="3" />
                  <path d="M5 10.5a7 7 0 0 0 14 0" />
                  <line x1="12" y1="17.5" x2="12" y2="21.5" />
                  <line x1="8.5" y1="21.5" x2="15.5" y2="21.5" />
                </svg>
                <span>Audio</span>
              </button>

              <textarea
                ref={composerInputRef}
                rows={1}
                value={composerText}
                onChange={(e) => setComposerText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    if (!isSending && (composerText.trim() || pendingAudioFile)) {
                      void submitToCopilot(composerText, pendingAudioFile);
                    }
                  }
                }}
                placeholder={
                  pendingAudioFile
                    ? "Nota opcional sobre este audio (o pulsa Enviar directo)..."
                    : "Describe el proyecto, pega notas o pide un ajuste..."
                }
                className="flex-1 min-h-[44px] max-h-[160px] overflow-y-hidden scrollbar-none resize-none px-4 py-[10px] text-sm leading-[22px] bg-white border border-[#13191B]/18 rounded-xl text-[#13191B] outline-none focus:outline-none focus:ring-0 focus:border-[#832158]"
              />
              <button
                type="submit"
                disabled={
                  isSending || (!composerText.trim() && !pendingAudioFile)
                }
                className="inline-flex items-center justify-center h-[44px] px-5 text-sm font-semibold bg-[#832158] text-white btn-asymmetric shadow-sm hover:bg-[#6E1A49] transition-colors shrink-0 disabled:bg-[#832158]/75 disabled:text-white/90 disabled:cursor-not-allowed"
              >
                {isSending ? "Enviando..." : "Enviar"}
              </button>
            </form>
          </div>
        </ArchitectPanel>
      </main>
      </div>

      {/* Drawer de Historial de Conversaciones */}
      {historyOpen && (
        <div className="print-hidden fixed inset-0 z-50 flex justify-end bg-[#13191B]/40 backdrop-blur-sm">
          <div className="w-full max-w-md bg-[#F2F4F5] h-full shadow-2xl border-l border-[#13191B]/15 p-6 flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-[#13191B]/12">
              <h2 className="font-display text-xl font-semibold text-[#13191B]">
                Conversaciones
              </h2>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                className="px-3 py-1 text-xs font-semibold bg-[#13191B] text-white btn-asymmetric"
              >
                Cerrar
              </button>
            </div>
            <div className="mt-4 space-y-3 overflow-y-auto flex-1">
              {conversations.length === 0 ? (
                <p className="text-xs text-[#4B555B] text-center py-8">
                  Todavía no hay conversaciones guardadas.
                </p>
              ) : (
                conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className={`w-full p-4 rounded-xl border transition-colors flex items-start justify-between gap-2 ${
                      conv.id === activeProposal?.id
                        ? "bg-white border-[#832158]"
                        : "bg-[#F8F9FA] border-[#13191B]/14 hover:border-[#13191B]/35"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveConvId(conv.id);
                        setHistoryOpen(false);
                      }}
                      className="text-left flex-1 min-w-0"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#166088] font-semibold tabular-nums">
                          {conv.code}
                        </span>
                        <span className="text-[#788288] tabular-nums">
                          {conv.date}
                        </span>
                      </div>
                      <div className="font-display font-semibold text-sm text-[#13191B] mt-1 truncate">
                        {conv.clientName}
                      </div>
                      <div className="text-xs text-[#4B555B] truncate">
                        {conv.projectTitle}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteConversation(conv.id)}
                      title="Eliminar conversación"
                      className="p-1.5 text-[#788288] hover:text-[#832158] rounded-lg shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Visor amplio de pantalla completa (A4 / SQL / Prompt Maestro Helium) */}
      {viewerOpen && activeProposal && (
        <div className="fixed inset-0 z-50 bg-[#E6E8E9] flex flex-col overflow-hidden">
          {/* Barra superior del visor */}
          <div className="print-hidden bg-[#F2F4F5] border-b border-[#13191B]/15 px-5 sm:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewerOpen(false)}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-[#13191B]/16 rounded-lg hover:border-[#832158]"
              >
                ← Volver a la charla
              </button>
              <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-[#13191B]/12">
                {(
                  [
                    { id: "proposal", label: "Propuesta Comercial" },
                    { id: "sql", label: "SQL Base" },
                    { id: "prompt", label: "Prompt Maestro (Helium)" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPreviewMode(tab.id)}
                    className={`px-3 py-1 text-xs font-semibold rounded-lg transition-colors ${
                      previewMode === tab.id
                        ? "bg-[#13191B] text-white"
                        : "text-[#4B555B] hover:text-[#13191B]"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {previewMode === "proposal" && (
                <>
                  <button
                    type="button"
                    onClick={() => setViewerQuickEditOpen((v) => !v)}
                    className="px-3 py-1.5 text-xs font-medium bg-white text-[#13191B] border border-[#13191B]/16 btn-asymmetric"
                  >
                    {viewerQuickEditOpen
                      ? "Ocultar ajustes"
                      : "Ajustes rápidos"}
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintPdf}
                    className="px-4 py-1.5 text-xs font-semibold bg-[#832158] text-white btn-asymmetric hover:opacity-95"
                  >
                    Descargar PDF
                  </button>
                </>
              )}
              {previewMode !== "proposal" && (
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      previewMode === "sql"
                        ? activeProposal.generatedSql
                        : activeProposal.masterPromptForHelium,
                      previewMode === "sql"
                        ? "SQL copiado al portapapeles"
                        : "Prompt Maestro copiado para Gemini Helium / Antigravity"
                    )
                  }
                  className="px-4 py-1.5 text-xs font-semibold bg-[#832158] text-white btn-asymmetric"
                >
                  Copiar{" "}
                  {previewMode === "sql" ? "SQL" : "Prompt Maestro"}
                </button>
              )}
            </div>
          </div>

          {/* Panel discreto de edición rápida dentro del visor */}
          {previewMode === "proposal" && viewerQuickEditOpen && (
            <div className="print-hidden bg-[#F8F9FA] border-b border-[#13191B]/12 px-5 sm:px-8 py-4 space-y-4">
              <div className="max-w-[820px] mx-auto grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                <div className="md:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-[#788288]">
                    Contacto
                  </label>
                  <input
                    type="text"
                    value={activeProposal.contactName}
                    onChange={(e) =>
                      updateActiveAndPersist(
                        (p) => ({ ...p, contactName: e.target.value }),
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#13191B]/18 rounded-lg focus:outline-none focus:border-[#832158]"
                  />
                </div>
                <div className="md:col-span-3 space-y-1">
                  <label className="block text-[11px] font-semibold text-[#788288]">
                    WhatsApp MoopCode
                  </label>
                  <input
                    type="text"
                    value={activeProposal.whatsappNumber}
                    onChange={(e) =>
                      updateActiveAndPersist(
                        (p) => ({ ...p, whatsappNumber: e.target.value }),
                        { debounceMs: 500 }
                      )
                    }
                    className="w-full px-3 py-1.5 text-xs bg-white border border-[#13191B]/18 rounded-lg tabular-nums focus:outline-none focus:border-[#832158]"
                  />
                </div>
                <div className="md:col-span-6 space-y-1.5">
                  <span className="block text-[11px] font-semibold text-[#788288]">
                    Alternar módulos opcionales
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {activeProposal.blocks.filter(
                      (b) => b.priority === "Opcional"
                    ).length === 0 ? (
                      <span className="text-xs text-[#788288]">
                        No hay módulos opcionales en esta propuesta.
                      </span>
                    ) : (
                      activeProposal.blocks
                        .filter((b) => b.priority === "Opcional")
                        .map((blk) => (
                          <button
                            key={blk.id}
                            type="button"
                            onClick={() =>
                              updateActiveAndPersist((p) => ({
                                ...p,
                                blocks: p.blocks.map((item) =>
                                  item.id === blk.id
                                    ? { ...item, enabled: !item.enabled }
                                    : item
                                ),
                              }))
                            }
                            className={`px-2.5 py-1 text-xs rounded-lg border transition-colors ${
                              blk.enabled
                                ? "bg-[#166088]/12 border-[#166088]/30 text-[#166088] font-medium"
                                : "bg-white border-[#13191B]/14 text-[#788288]"
                            }`}
                          >
                            {blk.enabled ? "✓ " : "+ "}
                            {blk.title} (+ {blk.priceBs} Bs.)
                          </button>
                        ))
                    )}
                  </div>
                </div>
              </div>

              {/* Control del módulo opcional de IA + barra de uso de ejemplo */}
              <div className="max-w-[820px] mx-auto pt-3 border-t border-[#13191B]/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-semibold text-[#13191B]">
                      Asistente inteligente (IA)
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleAiModule(!activeProposal.aiEnabled)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors ${
                        activeProposal.aiEnabled
                          ? "bg-[#0D5C54]/12 border-[#0D5C54]/30 text-[#0D5C54]"
                          : "bg-white border-[#13191B]/16 text-[#4B555B]"
                      }`}
                    >
                      {activeProposal.aiEnabled
                        ? "Activado (+ 500 Bs.)"
                        : "Activar (+ 500 Bs.)"}
                    </button>
                  </div>
                  {activeProposal.aiEnabled && (
                    <div className="flex flex-wrap gap-1.5">
                      {AI_PLAN_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateActiveAndPersist((p) => ({
                              ...p,
                              aiPlanId: opt.id,
                            }))
                          }
                          className={`px-2.5 py-1 text-[11px] rounded-lg border transition-colors ${
                            activeProposal.aiPlanId === opt.id
                              ? "bg-[#832158] text-white border-[#832158] font-medium"
                              : "bg-white border-[#13191B]/14 text-[#4B555B] hover:border-[#832158]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {activeProposal.aiEnabled && (
                  <div className="w-full md:w-72 p-2.5 rounded-xl bg-white border border-[#13191B]/12 space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-medium text-[#13191B]">
                        Ejemplo de barra de uso
                      </span>
                      <span className="font-display font-semibold tabular-nums text-[#832158]">
                        65% usado
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#E6E8E9] overflow-hidden">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: "65%",
                          background:
                            "linear-gradient(90deg, #0D5C54 0%, #832158 100%)",
                        }}
                      />
                    </div>
                    <p className="text-[10px] text-[#788288] leading-snug">
                      Con opción de recarga o pausa automática al llegar al 100%.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Área desplazable del documento */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-8">
            {previewMode === "proposal" && (
              <article
                id="moopcode-print-sheet"
                className="max-w-[820px] mx-auto bg-white shadow-md border border-[#13191B]/12 p-8 sm:p-12 text-[#13191B]"
              >
                <header className="border-t-4 border-[#832158] pt-4 pb-5 mb-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-[#13191B]/12">
                  <div>
                    <div className="font-display text-xl font-bold text-[#832158] tracking-[0.06em]">
                      MOOPCODE
                    </div>
                    <div className="text-xs text-[#4B555B]">
                      Desarrollo de Software a Medida
                    </div>
                  </div>
                  <div className="text-xs text-[#4B555B] sm:text-right space-y-0.5 tabular-nums">
                    <div>
                      <strong className="text-[#13191B]">Propuesta:</strong>{" "}
                      <span>{activeProposal.code}</span>
                    </div>
                    <div>
                      <strong className="text-[#13191B]">Fecha:</strong>{" "}
                      {activeProposal.date}
                    </div>
                    <div>
                      <strong className="text-[#13191B]">Vigencia:</strong>{" "}
                      {activeProposal.validity} calendario
                    </div>
                  </div>
                </header>

                <h1 className="font-display text-2xl sm:text-[26px] font-bold text-[#13191B] mb-1.5">
                  {activeProposal.projectTitle}
                </h1>
                <p className="text-[13px] text-[#4B555B] mb-5">
                  Desglose claro de funcionalidades, alcance e inversión para{" "}
                  <strong className="text-[#13191B]">
                    {activeProposal.clientName}
                  </strong>
                </p>

                <div className="bg-[#F6F7F9] border border-[#E2E6EA] px-4 py-3 text-xs grid grid-cols-1 sm:grid-cols-3 gap-2 mb-7">
                  <div>
                    <strong className="text-[#13191B]">Cliente:</strong>{" "}
                    {activeProposal.clientName}
                  </div>
                  <div>
                    <strong className="text-[#13191B]">Contacto:</strong>{" "}
                    {activeProposal.contactName}
                  </div>
                  <div>
                    <strong className="text-[#13191B]">Ciudad:</strong>{" "}
                    {activeProposal.city}
                  </div>
                  <div className="sm:col-span-3 pt-1.5 border-t border-[#E2E6EA] tabular-nums">
                    <strong className="text-[#13191B]">
                      WhatsApp MoopCode:
                    </strong>{" "}
                    {activeProposal.whatsappNumber}
                  </div>
                </div>

                {/* 1. Resumen ejecutivo */}
                <section className="mb-[26px] print-avoid-break">
                  <h2 className="font-display text-[16px] font-bold text-[#13191B] pb-1.5 border-b-[1.5px] border-[#13191B] mb-3">
                    1. Resumen ejecutivo
                  </h2>
                  <p className="text-[12.5px] text-[#374151] leading-[1.6]">
                    {activeProposal.executiveSummary}
                  </p>
                </section>

                {/* 2. Desglose modular */}
                <section className="mb-[26px] print-avoid-break">
                  <h2 className="font-display text-[16px] font-bold text-[#13191B] pb-1.5 border-b-[1.5px] border-[#13191B] mb-3">
                    2. Desglose modular del sistema
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12px] border border-[#D5DBE1]">
                      <thead>
                        <tr className="bg-[#F6F7F9] border-t-2 border-t-[#13191B] border-b-[1.5px] border-b-[#13191B]">
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[24%]">
                            Módulo / Parte
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[15%]">
                            Prioridad
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[47%]">
                            ¿Para qué sirve y por qué se usa?
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] text-right whitespace-nowrap w-[14%]">
                            Inversión
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {totals.orderedBlocks.map((b, idx) => {
                          const isOpt =
                            normalizePriority(b.priority) === "Opcional";
                          return (
                            <tr
                              key={b.id}
                              className={
                                idx % 2 === 1 ? "bg-[#FAFBFD]" : "bg-white"
                              }
                            >
                              <td className="py-[11px] px-3 align-top font-semibold text-[#13191B] border-r border-[#EEF0F3] border-b border-[#E2E6EA]">
                                {formatNumberedBlockTitle(b.title, idx)}
                              </td>
                              <td className="py-[11px] px-3 align-top whitespace-nowrap border-r border-[#EEF0F3] border-b border-[#E2E6EA]">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                    isOpt
                                      ? "bg-[#166088]/10 text-[#166088] border-[#166088]/20"
                                      : "bg-[#0D5C54]/10 text-[#0D5C54] border-[#0D5C54]/20"
                                  }`}
                                >
                                  {isOpt ? "Opcional" : "Indispensable"}
                                </span>
                              </td>
                              <td className="py-[11px] px-3 align-top text-[#374151] leading-[1.5] border-r border-[#EEF0F3] border-b border-[#E2E6EA]">
                                {b.purpose}
                              </td>
                              <td className="py-[11px] px-3 align-top text-right font-display font-bold text-[#13191B] tabular-nums whitespace-nowrap border-b border-[#E2E6EA]">
                                {isOpt ? "+ " : ""}
                                {b.priceBs} Bs.
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* 3. Opciones de inversión */}
                <section className="mb-[26px] print-avoid-break">
                  <h2 className="font-display text-[16px] font-bold text-[#13191B] pb-1.5 border-b-[1.5px] border-[#13191B] mb-3">
                    3. Opciones de inversión sugeridas
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12px] border border-[#D5DBE1]">
                      <thead>
                        <tr className="bg-[#F6F7F9] border-t-2 border-t-[#13191B] border-b-[1.5px] border-b-[#13191B]">
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[28%]">
                            Opción
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[54%]">
                            ¿Qué incluye?
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] text-right whitespace-nowrap w-[18%]">
                            Total (Pago Único)
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="border-b border-[#E2E6EA] bg-white">
                          <td className="py-[11px] px-3 font-semibold text-[#0D5C54] whitespace-nowrap border-r border-[#EEF0F3]">
                            Básica (Indispensable)
                          </td>
                          <td className="py-[11px] px-3 text-[#374151] border-r border-[#EEF0F3]">
                            {totals.basicDescription}
                          </td>
                          <td className="py-[11px] px-3 text-right font-display font-bold text-[#13191B] tabular-nums whitespace-nowrap">
                            {totals.basic.toLocaleString("es-BO")} Bs.
                          </td>
                        </tr>
                        <tr className="border-b border-[#E2E6EA] bg-[#832158]/[0.04]">
                          <td className="py-[11px] px-3 font-bold text-[#832158] border-l-[3px] border-l-[#832158] whitespace-nowrap border-r border-[#EEF0F3]">
                            Recomendada
                          </td>
                          <td className="py-[11px] px-3 text-[#374151] border-r border-[#EEF0F3]">
                            {totals.recommendedDescription}
                          </td>
                          <td className="py-[11px] px-3 text-right font-display font-bold text-[#832158] tabular-nums whitespace-nowrap">
                            {totals.recommended.toLocaleString("es-BO")} Bs.
                          </td>
                        </tr>
                        <tr className="bg-[#FAFBFD]">
                          <td className="py-[11px] px-3 font-semibold text-[#166088] whitespace-nowrap border-r border-[#EEF0F3]">
                            Completa
                          </td>
                          <td className="py-[11px] px-3 text-[#374151] border-r border-[#EEF0F3]">
                            {totals.completeDescription}
                          </td>
                          <td className="py-[11px] px-3 text-right font-display font-bold text-[#13191B] tabular-nums whitespace-nowrap">
                            {totals.complete.toLocaleString("es-BO")} Bs.
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* 4. Cronograma por fases */}
                <section className="mb-[26px] print-avoid-break">
                  <h2 className="font-display text-[16px] font-bold text-[#13191B] pb-1.5 border-b-[1.5px] border-[#13191B] mb-3">
                    4. Cronograma de implementación por fases ({computedTimelineLabel})
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12px] border border-[#D5DBE1]">
                      <thead>
                        <tr className="bg-[#F6F7F9] border-t-2 border-t-[#13191B] border-b-[1.5px] border-b-[#13191B]">
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[24%]">
                            Fase
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[56%]">
                            ¿Qué se entrega en esta etapa?
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] w-[20%]">
                            Duración Referencial
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeProposal.phases.map((ph, idx) => (
                          <tr
                            key={ph.id}
                            className={
                              idx % 2 === 1 ? "bg-[#FAFBFD]" : "bg-white"
                            }
                          >
                            <td className="py-[11px] px-3 font-semibold text-[#13191B] border-r border-[#EEF0F3] border-b border-[#E2E6EA]">
                              {ph.name}
                            </td>
                            <td className="py-[11px] px-3 text-[#374151] border-r border-[#EEF0F3] border-b border-[#E2E6EA]">
                              {ph.deliverable}
                            </td>
                            <td className="py-[11px] px-3 whitespace-nowrap text-[#13191B] font-medium tabular-nums border-b border-[#E2E6EA]">
                              {ph.duration}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* 5. Alcance incluido y exclusiones */}
                <section className="mb-[26px] print-avoid-break">
                  <h2 className="font-display text-[16px] font-bold text-[#13191B] pb-1.5 border-b-[1.5px] border-[#13191B] mb-3">
                    5. Alcance incluido y exclusiones
                  </h2>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12px] border border-[#D5DBE1]">
                      <thead>
                        <tr className="bg-[#F6F7F9] border-t-2 border-t-[#13191B] border-b-[1.5px] border-b-[#13191B]">
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-1/2">
                            Sí incluye esta propuesta
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] w-1/2">
                            No incluye (se coordina aparte)
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr className="bg-white">
                          <td className="py-3 px-4 align-top text-[#374151] border-r border-[#EEF0F3]">
                            <ul className="list-disc pl-4 space-y-1">
                              {allInclusions.map((item, idx) => (
                                <li key={`inc-${idx}`}>{item}</li>
                              ))}
                            </ul>
                          </td>
                          <td className="py-3 px-4 align-top text-[#374151]">
                            <ul className="list-disc pl-4 space-y-1">
                              {allExclusions.map((item, idx) => (
                                <li key={`exc-${idx}`}>{item}</li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* 6. Alternativas de hospedaje y consumo de IA */}
                <section className="mb-[26px] print-avoid-break">
                  <h2 className="font-display text-[16px] font-bold text-[#13191B] pb-1.5 border-b-[1.5px] border-[#13191B] mb-3">
                    6.{" "}
                    {showAiPlans
                      ? "Alternativas de hospedaje en línea y planes de consumo de IA"
                      : "Alternativas de hospedaje en línea"}
                  </h2>
                  <p className="text-[12.5px] text-[#374151] leading-[1.6] mb-3.5">
                    El desarrollo del proyecto se abona por única vez. Para la
                    disponibilidad diaria en internet se ofrecen las siguientes
                    modalidades:
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12px] border border-[#D5DBE1]">
                      <thead>
                        <tr className="bg-[#F6F7F9] border-t-2 border-t-[#13191B] border-b-[1.5px] border-b-[#13191B]">
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[30%]">
                            Modalidad
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[44%]">
                            ¿Cómo funciona?
                          </th>
                          <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] text-right whitespace-nowrap w-[26%]">
                            Mensual / Anual
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {hostingRows.map((row, idx) => (
                          <tr
                            key={`${row.label}-${idx}`}
                            className={`border-b border-[#E2E6EA] ${
                              idx % 2 === 1 ? "bg-[#FAFBFD]" : "bg-white"
                            }`}
                          >
                            <td
                              className={`py-[11px] px-3 align-top font-bold whitespace-nowrap border-r border-[#EEF0F3] ${
                                idx === 0 ? "text-[#166088]" : "text-[#13191B]"
                              }`}
                            >
                              {cleanPlainPrice(row.label)}
                            </td>
                            <td className="py-[11px] px-3 align-top text-[#374151] leading-[1.5] border-r border-[#EEF0F3]">
                              {cleanPlainPrice(row.detail)}
                            </td>
                            <td className="py-[11px] px-3 align-top text-right font-display font-bold text-[#13191B] tabular-nums whitespace-nowrap">
                              {cleanPlainPrice(row.monthlyText)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {showAiPlans && (
                    <div className="mt-4">
                      <p className="text-[12.5px] text-[#374151] leading-[1.6] mb-2.5">
                        El consumo mensual del{" "}
                        <strong className="text-[#13191B]">
                          Asistente inteligente / Automatización con IA
                        </strong>{" "}
                        se gestiona por separado del desarrollo único bajo
                        cualquiera de estos planes:
                      </p>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-[12px] border border-[#D5DBE1]">
                          <thead>
                            <tr className="bg-[#F6F7F9] border-t-2 border-t-[#13191B] border-b-[1.5px] border-b-[#13191B]">
                              <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[32%]">
                                Plan de consumo IA
                              </th>
                              <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-[46%]">
                                Uso referencial
                              </th>
                              <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] text-right whitespace-nowrap w-[22%]">
                                Mensualidad
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {AI_CONSUMPTION_PLANS.map((plan, idx) => (
                              <tr
                                key={plan.label}
                                className={`border-b border-[#E2E6EA] ${
                                  idx % 2 === 1 ? "bg-[#FAFBFD]" : "bg-white"
                                }`}
                              >
                                <td
                                  className={`py-[11px] px-3 align-top font-bold whitespace-nowrap border-r border-[#EEF0F3] ${
                                    idx < 3
                                      ? "text-[#166088]"
                                      : "text-[#13191B]"
                                  }`}
                                >
                                  {plan.label}
                                </td>
                                <td className="py-[11px] px-3 align-top text-[#374151] leading-[1.5] border-r border-[#EEF0F3]">
                                  {plan.detail}
                                </td>
                                <td className="py-[11px] px-3 align-top text-right font-display font-bold text-[#13191B] tabular-nums whitespace-nowrap">
                                  {cleanPlainPrice(plan.monthlyText)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>

                {/* 7. Expansión futura, garantía y soporte */}
                <section className="mb-6 print-avoid-break">
                  <h2 className="font-display text-[16px] font-bold text-[#13191B] pb-1.5 border-b-[1.5px] border-[#13191B] mb-3">
                    7.{" "}
                    {isSystemProposal
                      ? "Expansión futura, garantía y soporte"
                      : "Garantía, soporte y forma de pago"}
                  </h2>
                  {isSystemProposal ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-[12px] border border-[#D5DBE1]">
                        <thead>
                          <tr className="bg-[#F6F7F9] border-t-2 border-t-[#13191B] border-b-[1.5px] border-b-[#13191B]">
                            <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] border-r border-[#E2E6EA] w-1/2">
                              Cotización de nuevos flujos a futuro (referencial)
                            </th>
                            <th className="py-2.5 px-3 text-[10px] font-bold uppercase tracking-[0.05em] text-[#13191B] w-1/2">
                              Garantía y soporte posterior
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr className="bg-white">
                            <td className="py-3 px-4 align-top text-[#374151] border-r border-[#EEF0F3]">
                              <ul className="list-disc pl-4 space-y-1">
                                {FUTURE_EXPANSION_ITEMS.map((item) => (
                                  <li key={item.label}>
                                    <strong className="text-[#13191B]">
                                      {item.label}
                                    </strong>{" "}
                                    {item.detail}
                                  </li>
                                ))}
                              </ul>
                            </td>
                            <td className="py-3 px-4 align-top text-[#374151]">
                              <ul className="list-disc pl-4 space-y-1">
                                <li>
                                  <strong className="text-[#13191B]">
                                    Garantía total de 3 meses (0 Bs.):
                                  </strong>{" "}
                                  corrección gratuita de cualquier error de
                                  código entregado.
                                </li>
                                <li>
                                  <strong className="text-[#13191B]">
                                    Ajustes visuales post-garantía:
                                  </strong>{" "}
                                  desde 70 a 100 Bs.
                                </li>
                                <li>
                                  <strong className="text-[#13191B]">
                                    Ajustes de lógica post-garantía:
                                  </strong>{" "}
                                  desde 150 a 250 Bs.
                                </li>
                                <li>
                                  <strong className="text-[#13191B]">
                                    {SCOPE_CHANGE_CLAUSE_LABEL}
                                  </strong>{" "}
                                  {SCOPE_CHANGE_CLAUSE_TEXT}
                                </li>
                                <li>
                                  <strong className="text-[#13191B]">
                                    Forma de pago:
                                  </strong>{" "}
                                  50% de anticipo al iniciar y 50% contra
                                  entrega revisada.
                                </li>
                              </ul>
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="bg-[#F6F7F9] border border-[#D5DBE1] px-4 py-3 text-[12px] text-[#374151] leading-[1.5]">
                      <ul className="list-disc pl-4 space-y-1">
                        <li>
                          <strong className="text-[#13191B]">
                            Garantía total de 3 meses (0 Bs.):
                          </strong>{" "}
                          corrección gratuita de cualquier error de código
                          entregado.
                        </li>
                        <li>
                          <strong className="text-[#13191B]">
                            Ajustes visuales post-garantía:
                          </strong>{" "}
                          desde 70 a 100 Bs.
                        </li>
                        <li>
                          <strong className="text-[#13191B]">
                            Ajustes de lógica post-garantía:
                          </strong>{" "}
                          desde 150 a 250 Bs.
                        </li>
                        <li>
                          <strong className="text-[#13191B]">
                            {SCOPE_CHANGE_CLAUSE_LABEL}
                          </strong>{" "}
                          {SCOPE_CHANGE_CLAUSE_TEXT}
                        </li>
                        <li>
                          <strong className="text-[#13191B]">
                            Forma de pago:
                          </strong>{" "}
                          50% de anticipo al iniciar y 50% contra entrega
                          revisada.
                        </li>
                      </ul>
                    </div>
                  )}
                </section>

                <footer className="mt-6 pt-3 border-t border-[#D5DBE1] flex items-center justify-between text-[11px] text-[#788288]">
                  <span>MoopCode — Propuesta Técnica y Comercial</span>
                  <span className="tabular-nums">{activeProposal.code}</span>
                </footer>
              </article>
            )}

            {previewMode === "sql" && (
              <div className="max-w-[820px] mx-auto bg-white border border-[#13191B]/14 rounded-2xl p-6 shadow-sm">
                <pre className="font-mono-tech text-xs leading-relaxed text-[#13191B] whitespace-pre-wrap overflow-x-auto">
                  {activeProposal.generatedSql}
                </pre>
              </div>
            )}

            {previewMode === "prompt" && (
              <div className="max-w-[820px] mx-auto bg-white border border-[#13191B]/14 rounded-2xl p-6 shadow-sm space-y-3">
                <div className="pb-3 border-b border-[#13191B]/10 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#166088]">
                    Listo para pegar en tu plan web Gemini Helium o en Antigravity IDE
                  </span>
                  <span className="text-[11px] text-[#788288] tabular-nums">
                    Actualizado por {chatModelName}
                  </span>
                </div>
                <pre className="text-xs leading-relaxed text-[#13191B] whitespace-pre-wrap overflow-x-auto font-sans">
                  {activeProposal.masterPromptForHelium}
                </pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
