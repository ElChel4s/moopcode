import {
  getHostingOptionsForCategory,
  mergeUniqueExclusions,
  type ProposalTemplateCategory,
} from "@/lib/proposalTemplates";
import {
  AI_PLAN_OPTIONS,
  DEFAULT_EXCLUSIONS,
  DEFAULT_INCLUSIONS,
  HOSTING_OPTIONS,
  type AiPlanId,
  type AiPlanOption,
  type AudioTranscriptionSummary,
  type ChatAction,
  type ChatMessage,
  type GeminiProposalPatch,
  type HostingOption,
  type ModulePriority,
  type PhaseItem,
  type ProposalBlock,
  type ProposalHostingItem,
  type ProposalRecord,
  type QuoteStatus,
} from "../_types";

export const DEFAULT_STARTER_BLOCKS: ProposalBlock[] = [
  {
    id: "b-base",
    enabled: true,
    priority: "Indispensable",
    title: "1. Base del sistema",
    purpose:
      "Prepara el espacio privado en la nube, la base de datos donde se guarda tu información y el funcionamiento inicial en computadora y celular.",
    priceBs: 500,
    catalogSlug: "core-base",
  },
  {
    id: "b-auth",
    enabled: true,
    priority: "Indispensable",
    title: "2. Acceso de personal",
    purpose:
      "Permite que cada persona entre con su propio usuario y contraseña, evitando cambios sin permiso o confusiones entre turnos.",
    priceBs: 200,
    catalogSlug: "auth-rbac",
  },
  {
    id: "b-core",
    enabled: true,
    priority: "Indispensable",
    title: "3. Flujo principal",
    purpose:
      "La pantalla diaria de trabajo para registrar operaciones, calcular totales automáticamente y consultar el estado de cada tarea.",
    priceBs: 400,
    catalogSlug: null,
  },
];

export const DEFAULT_STARTER_PHASES: PhaseItem[] = [
  {
    id: "ph-1",
    name: "Fase 1. Base y diseño",
    deliverable:
      "Estructura inicial, paleta visual adaptada a tu negocio y pantalla de acceso.",
    duration: "3–5 días hábiles",
  },
  {
    id: "ph-2",
    name: "Fase 2. Operación diaria",
    deliverable:
      "Flujo principal de trabajo, reglas acordadas y generación de comprobantes.",
    duration: "5–8 días hábiles",
  },
  {
    id: "ph-3",
    name: "Fase 3. Pruebas y entrega",
    deliverable:
      "Pruebas con datos reales, ajustes finales, capacitación y puesta en marcha.",
    duration: "2–4 días hábiles",
  },
];

export function formatBoliviaDateLabel(date: Date = new Date()): string {
  const formatted = new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
  return formatted.replace(".", "");
}

export function formatBoliviaTime(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("es-BO", {
    timeZone: "America/La_Paz",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function sanitizePlainCurrencyText(value: string): string {
  return value
    .replace(/\\tilde\{\s*n\s*\}/g, "ñ")
    .replace(/\tilde\{\s*n\s*\}/g, "ñ")
    .replace(/\\tilde\{\s*N\s*\}/g, "Ñ")
    .replace(/\tilde\{\s*N\s*\}/g, "Ñ")
    .replace(/\\overline\{\s*n\s*\}/g, "ñ")
    .replace(/\\overline\{\s*N\s*\}/g, "Ñ")
    .replace(/\\~\{\s*n\s*\}/g, "ñ")
    .replace(/\\~\{\s*N\s*\}/g, "Ñ")
    .replace(/\\~n/g, "ñ")
    .replace(/\\~N/g, "Ñ")
    .replace(/\\(?:text|mathrm|mathbf)\{([^}]*)\}/g, "$1")
    .replace(/\\[,;! ]/g, " ")
    .replace(/\\\$/g, "")
    .replace(/\$/g, "")
    .replace(/~/g, " ")
    .replace(/\s+\)/g, ")")
    .replace(/\(\s+/g, "(")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function formatHostingPriceText(opt: HostingOption): string {
  if (opt.feeBs <= 0) {
    return "0 Bs./mes (0 Bs./año)";
  }
  return `${opt.feeBs} Bs./mes (o ${opt.annualFeeBs} Bs./año)`;
}

export function getHostingOption(hostingId: string): HostingOption {
  return (
    HOSTING_OPTIONS.find((item) => item.id === hostingId) ??
    HOSTING_OPTIONS.find((item) => item.id === "vps-50") ??
    HOSTING_OPTIONS[0]
  );
}

export function detectInternalProposalCategory(
  proposal: Pick<ProposalRecord, "hostingId" | "projectTitle">
): ProposalTemplateCategory {
  if (proposal.hostingId === "web-10" || proposal.hostingId === "web-40") {
    return "web";
  }
  const isExplicitWeb =
    /\b(landing|página web|pagina web|sitio web)\b/i.test(
      proposal.projectTitle
    ) && !/\bsistema\b/i.test(proposal.projectTitle);
  return isExplicitWeb ? "web" : "sistema";
}

export function resolveProposalHostingRows(
  proposal: Pick<ProposalRecord, "hostingId" | "projectTitle" | "blocks">
): ProposalHostingItem[] {
  const category = detectInternalProposalCategory(proposal);
  return getHostingOptionsForCategory(category, proposal.blocks);
}

export function getAiPlanOption(aiPlanId: AiPlanId): AiPlanOption {
  return (
    AI_PLAN_OPTIONS.find((item) => item.id === aiPlanId) ?? AI_PLAN_OPTIONS[0]
  );
}

export function computeProposalTotals(blocks: ProposalBlock[]) {
  const indispensable = blocks.filter((b) => b.priority === "Indispensable");
  const optional = blocks.filter((b) => b.priority === "Opcional");
  const orderedBlocks = [...indispensable, ...optional];

  const activeIndispensable = indispensable.filter((b) => b.enabled);
  const enabledOptional = optional.filter((b) => b.enabled);

  // Si ningún módulo opcional está activo, Recomendada sugiere el primer opcional de mayor impacto
  const highestImpactOptional =
    optional.length > 0
      ? optional.reduce(
          (best, item) => (item.priceBs > best.priceBs ? item : best),
          optional[0]
        )
      : null;

  const recommendedOptionals =
    enabledOptional.length > 0
      ? enabledOptional
      : highestImpactOptional
      ? [highestImpactOptional]
      : [];

  const basic = activeIndispensable.reduce(
    (acc, b) => acc + Number(b.priceBs || 0),
    0
  );
  const recommended =
    basic +
    recommendedOptionals.reduce((acc, b) => acc + Number(b.priceBs || 0), 0);
  const complete = orderedBlocks.reduce(
    (acc, b) => acc + Number(b.priceBs || 0),
    0
  );
  const activeCount = activeIndispensable.length + recommendedOptionals.length;

  const cleanOptNames = recommendedOptionals.map((b) =>
    b.title.replace(/^\d+\.\s*/, "").trim()
  );

  const basicDescription =
    activeIndispensable.length > 0
      ? `Módulos indispensables (1 al ${activeIndispensable.length}): listo para operar desde el primer día.`
      : "Módulos indispensables para operar desde el primer día.";

  const recommendedDescription =
    cleanOptNames.length > 0
      ? `Base indispensable + ${cleanOptNames.join(", ")}.`
      : `Base indispensable (${activeIndispensable.length} módulos activos).`;

  const completeDescription =
    orderedBlocks.length > 0
      ? `Todos los módulos contemplados en esta propuesta (1 al ${orderedBlocks.length}).`
      : "Todos los módulos contemplados en esta propuesta.";

  return {
    basic,
    recommended,
    complete,
    activeCount,
    orderedBlocks,
    basicDescription,
    recommendedDescription,
    completeDescription,
  };
}

export function resolveProposalScopeLists(
  proposal: Pick<
    ProposalRecord,
    "inclusions" | "exclusions" | "inclusionsExtra" | "exclusionsExtra"
  > | null | undefined
): { inclusions: string[]; exclusions: string[] } {
  const explicitInclusions = proposal?.inclusions?.filter((s) => s.trim()) ?? [];
  const explicitExclusions = proposal?.exclusions?.filter((s) => s.trim()) ?? [];

  const inclusions =
    explicitInclusions.length > 0
      ? explicitInclusions
      : [...DEFAULT_INCLUSIONS, ...(proposal?.inclusionsExtra ?? [])];

  const exclusions =
    explicitExclusions.length > 0
      ? mergeUniqueExclusions(explicitExclusions, [], 10)
      : mergeUniqueExclusions(
          proposal?.exclusionsExtra ?? [],
          DEFAULT_EXCLUSIONS,
          10
        );

  return { inclusions, exclusions };
}

export function buildFallbackSql(proposal: ProposalRecord): string {
  const slug =
    proposal.clientName
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "_")
      .replace(/_+/g, "_")
      .replace(/^_|_$/g, "")
      .slice(0, 14) || "cliente";
  const selectedHosting = getHostingOption(proposal.hostingId);
  const enabledBlocks = proposal.blocks.filter((b) => b.enabled);
  const tables =
    enabledBlocks.length > 0
      ? enabledBlocks
          .map((b) => {
            const safeBlock = b.id.replace(/[^a-z0-9]/gi, "_").toLowerCase();
            return `-- Módulo: ${b.title} (${b.priority})\nCREATE TABLE IF NOT EXISTS public.${slug}_${safeBlock} (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  notes text,\n  created_at timestamptz NOT NULL DEFAULT now()\n);`;
          })
          .join("\n\n")
      : `-- Sin módulos activos aún para ${proposal.clientName}`;

  return `-- Esquema base adaptado para ${proposal.clientName} (${proposal.code})\n-- Hospedaje previsto: ${selectedHosting.label}\n\n${tables}`;
}

export function buildFallbackHeliumPrompt(proposal: ProposalRecord): string {
  const selectedHosting = getHostingOption(proposal.hostingId);
  const selectedAiPlan = getAiPlanOption(proposal.aiPlanId);
  const totals = computeProposalTotals(proposal.blocks);
  const activeList = proposal.blocks
    .filter((b) => b.enabled)
    .map(
      (b) =>
        `- ${b.title} [${b.priority} · ${b.priority === "Opcional" ? "+ " : ""}${b.priceBs} Bs.]: ${b.purpose}`
    )
    .join("\n");
  const phasesList = proposal.phases
    .map((p) => `- ${p.name} (${p.duration}): ${p.deliverable}`)
    .join("\n");

  return [
    `Actúa como Arquitecto Full-Stack Senior en Next.js App Router, TypeScript estricto, Tailwind CSS y PostgreSQL/Supabase con RLS.`,
    `Proyecto: "${proposal.projectTitle}" (${proposal.code})`,
    `Cliente: ${proposal.clientName} · Rubro: ${proposal.sector} · Ciudad: ${proposal.city}`,
    `Resumen ejecutivo: ${proposal.executiveSummary}`,
    ``,
    `Módulos acordados (Inversión recomendada: Bs. ${totals.recommended.toLocaleString("es-BO")}):`,
    activeList || "- Pendiente de definir módulos",
    ``,
    `Cronograma por fases:`,
    phasesList || "- Pendiente de definir fases",
    ``,
    proposal.aiEnabled
      ? `Integración IA: Incluir Asistente Inteligente bajo plan "${selectedAiPlan.label}" con barra de consumo y pausa automática al llegar al 100%.`
      : `Integración IA: No solicitada en esta etapa.`,
    `Hospedaje previsto: ${selectedHosting.label}.`,
    ``,
    `Entregables técnicos esperados:`,
    `1. Esquema SQL idempotente con restricciones CHECK, llaves foráneas e índices.`,
    `2. Políticas RLS seguras por rol y autenticación SSR.`,
    `3. Interfaz limpia, intuitiva para personal no técnico y responsive en desktop y móvil.`,
  ].join("\n");
}

export function serializeProposalMarkdown(proposal: ProposalRecord): string {
  const totals = computeProposalTotals(proposal.blocks);
  const hosting = getHostingOption(proposal.hostingId);
  const aiPlan = getAiPlanOption(proposal.aiPlanId);
  const blocksMd = proposal.blocks
    .filter((b) => b.enabled)
    .map(
      (b) =>
        `- **${b.title}** (${b.priority} · ${b.priority === "Opcional" ? "+ " : ""}${b.priceBs} Bs.): ${b.purpose}`
    )
    .join("\n");

  return [
    `# ${proposal.projectTitle}`,
    `**Código:** ${proposal.code} · **Cliente:** ${proposal.clientName} · **Ciudad:** ${proposal.city}`,
    ``,
    `## Resumen ejecutivo`,
    proposal.executiveSummary,
    ``,
    `## Módulos activos`,
    blocksMd || "- Sin módulos activos",
    ``,
    `## Inversión`,
    `- Básica (Indispensable): Bs. ${totals.basic.toLocaleString("es-BO")}`,
    `- Recomendada (Actual): Bs. ${totals.recommended.toLocaleString("es-BO")}`,
    `- Completa: Bs. ${totals.complete.toLocaleString("es-BO")}`,
    ``,
    `## Hospedaje e IA`,
    `- Hospedaje: ${hosting.label}`,
    proposal.aiEnabled
      ? `- Asistente IA: Activo (${aiPlan.label})`
      : `- Asistente IA: No activado`,
  ].join("\n");
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && v.trim().length > 0)
    : [];
}

export function normalizePriority(value: unknown): ModulePriority {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (
    normalized === "opcional" ||
    normalized === "optional" ||
    normalized.includes("opc") ||
    normalized.includes("opt")
  ) {
    return "Opcional";
  }
  if (
    normalized === "indispensable" ||
    normalized === "essential" ||
    normalized.includes("indis") ||
    normalized.includes("esen") ||
    normalized.includes("essen")
  ) {
    return "Indispensable";
  }
  return "Indispensable";
}

export function slugifyProposalItemId(
  rawId: unknown,
  label: string,
  prefix: string,
  index: number
): string {
  const explicit = asString(rawId).trim();
  if (explicit) return explicit.slice(0, 60);
  const slug = label
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return slug ? `${prefix}-${slug}` : `${prefix}-${index + 1}`;
}

function normalizeAiPlanId(value: unknown): AiPlanId {
  if (
    value === "ai-30" ||
    value === "ai-50" ||
    value === "ai-100" ||
    value === "ai-own"
  ) {
    return value;
  }
  return "ai-30";
}

function normalizeQuoteStatus(value: unknown): QuoteStatus {
  if (
    value === "DRAFT" ||
    value === "SENT" ||
    value === "APPROVED" ||
    value === "REJECTED"
  ) {
    return value;
  }
  return "DRAFT";
}

function parseHostingOptions(raw: unknown): ProposalHostingItem[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const list: ProposalHostingItem[] = [];
  raw.forEach((item) => {
    const obj = asRecord(item);
    const label = asString(obj.label).trim().slice(0, 120);
    const detail = asString(obj.detail).trim().slice(0, 260);
    const monthlyText = sanitizePlainCurrencyText(
      asString(obj.monthlyText)
    ).slice(0, 80);
    if (!label || !monthlyText) return;
    list.push({
      label,
      detail: detail || "Modalidad de disponibilidad en línea.",
      monthlyText,
    });
  });
  return list.length > 0 ? list : undefined;
}

function parseBlocks(raw: unknown): ProposalBlock[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_STARTER_BLOCKS;
  }
  const parsed: ProposalBlock[] = [];
  raw.forEach((item, index) => {
    const obj = asRecord(item);
    const title = asString(obj.title || obj.name).trim();
    if (!title) return;
    parsed.push({
      id: slugifyProposalItemId(obj.id, title, "block", index),
      enabled:
        typeof obj.enabled === "boolean"
          ? obj.enabled
          : obj.enabled === "false"
          ? false
          : true,
      priority: normalizePriority(obj.priority),
      title,
      purpose: asString(
        obj.purpose || obj.description,
        "Módulo funcional adaptado al flujo del cliente."
      ),
      priceBs: Math.max(0, Math.round(Number(obj.priceBs ?? obj.price_bs) || 0)),
      catalogSlug:
        typeof obj.catalogSlug === "string"
          ? obj.catalogSlug
          : typeof obj.slug === "string"
          ? obj.slug
          : null,
    });
  });
  return parsed.length > 0 ? parsed : DEFAULT_STARTER_BLOCKS;
}

function parsePhases(raw: unknown): PhaseItem[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_STARTER_PHASES;
  }
  const parsed: PhaseItem[] = [];
  raw.forEach((item, index) => {
    const obj = asRecord(item);
    const name = asString(obj.name).trim();
    if (!name) return;
    parsed.push({
      id: slugifyProposalItemId(obj.id, name, "ph", index),
      name,
      deliverable: asString(obj.deliverable, "Entrega y validación funcional."),
      duration: asString(obj.duration, "3–5 días hábiles"),
    });
  });
  return parsed.length > 0 ? parsed : DEFAULT_STARTER_PHASES;
}

function parseActions(raw: unknown): ChatAction[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const validTypes = new Set([
    "add_roles",
    "set_hosting_50",
    "set_hosting_75",
    "set_basic_only",
    "plain_language",
    "add_phases",
    "add_ai",
    "send_prompt",
  ]);
  const list: ChatAction[] = [];
  raw.forEach((item, idx) => {
    const obj = asRecord(item);
    const label = asString(obj.label).trim();
    if (!label) return;
    const rawType = asString(obj.actionType, "send_prompt");
    list.push({
      id: asString(obj.id, `act-${idx + 1}`),
      label,
      actionType: (validTypes.has(rawType)
        ? rawType
        : "send_prompt") as ChatAction["actionType"],
      messageText: asString(obj.messageText) || undefined,
    });
  });
  return list.length > 0 ? list : undefined;
}

function parseAudioSummary(raw: unknown): AudioTranscriptionSummary | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const obj = asRecord(raw);
  const transcriptExcerpt = asString(obj.transcriptExcerpt).trim();
  if (!transcriptExcerpt) return undefined;
  return {
    fileName: asString(obj.fileName, "audio-whatsapp"),
    detectedClient: asString(obj.detectedClient, "Por confirmar"),
    detectedSector: asString(obj.detectedSector, "Por confirmar"),
    needs: asStringArray(obj.needs),
    painPoints: asStringArray(obj.painPoints),
    openQuestions: asStringArray(obj.openQuestions),
    transcriptExcerpt,
  };
}

function parseMessages(raw: unknown): ChatMessage[] {
  if (!Array.isArray(raw)) return [];
  const list: ChatMessage[] = [];
  raw.forEach((item, index) => {
    const obj = asRecord(item);
    const text = asString(obj.text).trim();
    if (!text) return;
    list.push({
      id: asString(obj.id, `msg-${index + 1}`),
      sender: obj.sender === "operator" ? "operator" : "copilot",
      time: asString(obj.time, "00:00"),
      text,
      memoryNote: asString(obj.memoryNote) || undefined,
      actions: parseActions(obj.actions),
      audioSummary: parseAudioSummary(obj.audioSummary),
    });
  });
  return list;
}

export interface RawQuoteHistoryRow {
  id: string;
  quote_code?: string | null;
  prospect_name: string;
  rubro: string;
  raw_meeting_notes: string;
  target_budget_bs: number | null;
  recommended_modules: unknown;
  total_quoted_bs: number;
  generated_proposal_md: string;
  generated_sql_adapted: string | null;
  generated_ide_prompt: string | null;
  status: string;
  messages_json?: unknown;
  proposal_state_json?: unknown;
  created_at: string;
  updated_at?: string | null;
}

export function mapDbRowToProposal(row: RawQuoteHistoryRow): ProposalRecord {
  const state = asRecord(row.proposal_state_json);
  const createdDate = row.created_at ? new Date(row.created_at) : new Date();
  const fallbackCode = `PROP-${createdDate.getFullYear()}-${row.id
    .slice(0, 4)
    .toUpperCase()}`;

  const rawBlocks =
    Array.isArray(state.blocks) && state.blocks.length > 0
      ? state.blocks
      : row.recommended_modules;

  const baseRecord: ProposalRecord = {
    id: row.id,
    code: asString(row.quote_code).trim() || fallbackCode,
    date: asString(state.date).trim() || formatBoliviaDateLabel(createdDate),
    validity: asString(state.validity).trim() || "15 días",
    clientName:
      asString(state.clientName).trim() || row.prospect_name || "Nuevo Prospecto",
    contactName: asString(state.contactName).trim() || "Por definir",
    sector: asString(state.sector).trim() || row.rubro || "Comercial",
    city: asString(state.city).trim(),
    whatsappNumber:
      asString(state.whatsappNumber).trim().replace(/70000000/g, "75857759") ||
      "+591 75857759",
    projectTitle:
      asString(state.projectTitle).trim() ||
      `Sistema Web a Medida — ${row.prospect_name || "Cliente"}`,
    executiveSummary:
      asString(state.executiveSummary).trim() ||
      "Propuesta técnica y económica diseñada para ordenar, digitalizar y agilizar la operación diaria del negocio.",
    hostingId:
      HOSTING_OPTIONS.some((h) => h.id === state.hostingId)
        ? String(state.hostingId)
        : "vps-50",
    hostingOptions: parseHostingOptions(state.hostingOptions),
    aiEnabled: Boolean(state.aiEnabled),
    aiPlanId: normalizeAiPlanId(state.aiPlanId),
    blocks: parseBlocks(rawBlocks),
    phases: parsePhases(state.phases),
    inclusions: asStringArray(state.inclusions),
    exclusions: asStringArray(state.exclusions),
    inclusionsExtra: asStringArray(state.inclusionsExtra),
    exclusionsExtra: asStringArray(state.exclusionsExtra),
    masterPromptForHelium: asString(row.generated_ide_prompt).trim(),
    generatedSql: asString(row.generated_sql_adapted).trim(),
    status: normalizeQuoteStatus(row.status),
    rawMeetingNotes: row.raw_meeting_notes || "",
    targetBudgetBs:
      row.target_budget_bs !== null && row.target_budget_bs !== undefined
        ? Number(row.target_budget_bs)
        : null,
    messages: parseMessages(row.messages_json),
  };

  if (!baseRecord.generatedSql) {
    baseRecord.generatedSql = buildFallbackSql(baseRecord);
  }
  if (!baseRecord.masterPromptForHelium) {
    baseRecord.masterPromptForHelium = buildFallbackHeliumPrompt(baseRecord);
  }

  return baseRecord;
}

export function buildQuotesHistoryDbPayload(proposal: ProposalRecord) {
  const totals = computeProposalTotals(proposal.blocks);
  const generatedSql = proposal.generatedSql.trim() || buildFallbackSql(proposal);
  const masterPrompt =
    proposal.masterPromptForHelium.trim() ||
    buildFallbackHeliumPrompt(proposal);

  return {
    quote_code: proposal.code,
    prospect_name: proposal.clientName.trim() || "Nuevo Prospecto",
    rubro: proposal.sector.trim() || "Comercial",
    raw_meeting_notes:
      proposal.rawMeetingNotes.trim() ||
      `Propuesta ${proposal.code}: ${proposal.projectTitle}`,
    target_budget_bs: proposal.targetBudgetBs,
    recommended_modules: proposal.blocks,
    total_quoted_bs: totals.recommended,
    generated_proposal_md: serializeProposalMarkdown(proposal),
    generated_sql_adapted: generatedSql,
    generated_ide_prompt: masterPrompt,
    status: proposal.status,
    messages_json: proposal.messages,
    proposal_state_json: {
      date: proposal.date,
      validity: proposal.validity,
      clientName: proposal.clientName,
      contactName: proposal.contactName,
      sector: proposal.sector,
      city: proposal.city,
      whatsappNumber: proposal.whatsappNumber,
      projectTitle: proposal.projectTitle,
      executiveSummary: proposal.executiveSummary,
      hostingId: proposal.hostingId,
      hostingOptions: proposal.hostingOptions ?? [],
      aiEnabled: proposal.aiEnabled,
      aiPlanId: proposal.aiPlanId,
      blocks: proposal.blocks,
      phases: proposal.phases,
      inclusions: proposal.inclusions ?? [],
      exclusions: proposal.exclusions ?? [],
      inclusionsExtra: proposal.inclusionsExtra ?? [],
      exclusionsExtra: proposal.exclusionsExtra ?? [],
    },
    updated_at: new Date().toISOString(),
  };
}

export function mergeProposalPatch(
  current: ProposalRecord,
  patch: GeminiProposalPatch | undefined,
  masterPrompt?: string
): ProposalRecord {
  const next: ProposalRecord = {
    ...current,
    clientName: patch?.clientName?.trim() || current.clientName,
    contactName: patch?.contactName?.trim() || current.contactName,
    sector: patch?.sector?.trim() || current.sector,
    city: patch?.city?.trim() || current.city,
    whatsappNumber: current.whatsappNumber,
    projectTitle: patch?.projectTitle?.trim() || current.projectTitle,
    executiveSummary:
      patch?.executiveSummary?.trim() || current.executiveSummary,
    hostingId:
      patch?.hostingId &&
      HOSTING_OPTIONS.some((item) => item.id === patch.hostingId)
        ? patch.hostingId
        : current.hostingId,
    hostingOptions:
      Array.isArray(patch?.hostingOptions) && patch.hostingOptions.length > 0
        ? parseHostingOptions(patch.hostingOptions)
        : current.hostingOptions,
    aiEnabled:
      typeof patch?.aiEnabled === "boolean"
        ? patch.aiEnabled
        : current.aiEnabled,
    aiPlanId: patch?.aiPlanId
      ? normalizeAiPlanId(patch.aiPlanId)
      : current.aiPlanId,
    targetBudgetBs:
      typeof patch?.targetBudgetBs === "number"
        ? patch.targetBudgetBs
        : current.targetBudgetBs,
    inclusions:
      Array.isArray(patch?.inclusions) && patch.inclusions.length > 0
        ? patch.inclusions
        : current.inclusions,
    exclusions:
      Array.isArray(patch?.exclusions) && patch.exclusions.length > 0
        ? patch.exclusions
        : current.exclusions,
    inclusionsExtra:
      Array.isArray(patch?.inclusionsExtra) && patch.inclusionsExtra.length > 0
        ? patch.inclusionsExtra
        : current.inclusionsExtra,
    exclusionsExtra:
      Array.isArray(patch?.exclusionsExtra) && patch.exclusionsExtra.length > 0
        ? patch.exclusionsExtra
        : current.exclusionsExtra,
    generatedSql: patch?.generatedSql?.trim() || current.generatedSql,
    blocks:
      Array.isArray(patch?.blocks) && patch.blocks.length > 0
        ? parseBlocks(patch.blocks)
        : current.blocks,
    phases:
      Array.isArray(patch?.phases) && patch.phases.length > 0
        ? parsePhases(patch.phases)
        : current.phases,
    masterPromptForHelium:
      masterPrompt?.trim() || current.masterPromptForHelium,
  };

  if (!patch?.generatedSql?.trim() && Array.isArray(patch?.blocks)) {
    next.generatedSql = buildFallbackSql(next);
  }
  if (!masterPrompt?.trim()) {
    next.masterPromptForHelium = buildFallbackHeliumPrompt(next);
  }

  return next;
}
