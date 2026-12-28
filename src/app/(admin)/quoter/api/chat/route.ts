import { NextResponse } from "next/server";
import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { z } from "zod";
import {
  didClientRequestOrAcceptAi,
  ensureDistinctOptionalSelection,
  getDefaultPhases,
  hasSelectedAiModule,
  isAiProposalModule,
  userExplicitlyRequestsAllOptionals,
  userExplicitlyRequestsBasicOnly,
  type ComplexityDurationTier,
  type ProposalTemplateCategory,
} from "@/lib/proposalTemplates";
import {
  AI_CONSULTATIVE_RULE,
  PLAIN_CURRENCY_RULE,
  SYSTEM_PRICING_RULES,
  WEB_PRICING_RULES,
} from "@/lib/quoterPricingRules";
import {
  AI_PLAN_OPTIONS,
  HOSTING_OPTIONS,
  type AudioTranscriptionSummary,
  type CatalogModuleSummary,
  type ChatMessage,
  type KnownClientSummary,
  type ProposalRecord,
} from "../../_types";
import { requireQuoterAdmin } from "../../_lib/auth";
import {
  fetchSingleQuoteRow,
  isMissingMigrationColumnError,
  loadCatalogAndClientsContext,
} from "../../_lib/context-loader";
import {
  buildQuotesHistoryDbPayload,
  detectInternalProposalCategory,
  formatBoliviaTime,
  mapDbRowToProposal,
  mergeProposalPatch,
  normalizePriority,
  sanitizePlainCurrencyText,
  slugifyProposalItemId,
} from "../../_lib/proposal-helpers";

const MAX_AUDIO_BYTES = 20 * 1024 * 1024; // 20 MB

const AUDIO_EXTENSION_TO_MIME: Record<string, string> = {
  ogg: "audio/ogg",
  opus: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  wav: "audio/wav",
  webm: "audio/webm",
  aac: "audio/aac",
};

const jsonChatSchema = z.object({
  quoteId: z.string().uuid("Identificador de conversación inválido."),
  message: z
    .string()
    .trim()
    .min(1, "Escribe un mensaje antes de enviar.")
    .max(8000, "El mensaje excede el límite de caracteres."),
});

const AUDIO_EXTRACTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    detectedClient: {
      type: Type.STRING,
      description: "Nombre del negocio, empresa o persona mencionada en el audio, o 'Por confirmar'.",
    },
    detectedSector: {
      type: Type.STRING,
      description: "Rubro o industria del negocio detectado en el audio, o 'Por confirmar'.",
    },
    needs: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Lista concisa de funcionalidades o necesidades concretas solicitadas.",
    },
    painPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Problemas operativos, cuellos de botella o dolores expresados por el cliente.",
    },
    openQuestions: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: "Dudas pendientes, temas ambiguos o decisiones que falta aclarar con el cliente.",
    },
    transcriptExcerpt: {
      type: Type.STRING,
      description: "Transcripción limpia y fiel del audio en español, redactada para lectura rápida.",
    },
    handoffBrief: {
      type: Type.STRING,
      description: "Resumen estructurado y completo listo para que el Arquitecto Cotizador arme o actualice la propuesta.",
    },
  },
  required: [
    "detectedClient",
    "detectedSector",
    "needs",
    "painPoints",
    "openQuestions",
    "transcriptExcerpt",
    "handoffBrief",
  ],
};

const COPILOT_RESPONSE_SCHEMA: Schema = {
  type: Type.OBJECT,
  properties: {
    replyText: {
      type: Type.STRING,
      description:
        "Respuesta conversacional clara al operador en español. Explica qué actualizaste y haz preguntas de descubrimiento si aún faltan definiciones clave.",
    },
    memoryNote: {
      type: Type.STRING,
      nullable: true,
      description:
        "Nota corta de memoria si cambiaron datos de la propuesta (ej. 'Actualicé: Empresa X · 6 módulos · Hosting 75 Bs./mes').",
    },
    actions: {
      type: Type.ARRAY,
      nullable: true,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          label: { type: Type.STRING },
          actionType: {
            type: Type.STRING,
            enum: [
              "add_roles",
              "set_hosting_50",
              "set_hosting_75",
              "set_basic_only",
              "plain_language",
              "add_phases",
              "add_ai",
              "send_prompt",
            ],
          },
          messageText: {
            type: Type.STRING,
            nullable: true,
          },
        },
        required: ["id", "label", "actionType"],
      },
    },
    proposalPatch: {
      type: Type.OBJECT,
      nullable: true,
      description:
        "Actualización completa y específica de la propuesta para el cliente. Nunca devuelvas whatsappNumber.",
      properties: {
        clientName: {
          type: Type.STRING,
          description: "Solo el nombre puntual del cliente/empresa (máx. 60 caracteres), sin notas.",
        },
        contactName: {
          type: Type.STRING,
          description: "Solo el nombre puntual de la persona de contacto (máx. 60 caracteres).",
        },
        city: {
          type: Type.STRING,
          description: "Solo el nombre de la ciudad en Bolivia (máx. 60 caracteres).",
        },
        sector: {
          type: Type.STRING,
          description: "Solo el rubro puntual del negocio (máx. 60 caracteres).",
        },
        projectTitle: {
          type: Type.STRING,
          description: "Título corto y comercial del sistema (máx. 90 caracteres).",
        },
        executiveSummary: {
          type: Type.STRING,
          description:
            "1 párrafo formal de 3 a 4 líneas máximo nombrando el problema real, flujo específico y beneficio concreto.",
        },
        hostingId: {
          type: Type.STRING,
          enum: ["web-10", "web-40", "vps-50", "vps-75", "own-0"],
        },
        hostingOptions: {
          type: Type.ARRAY,
          description:
            "Modalidades de hospedaje en texto plano exacto (mensual y anual, sin '$' ni LaTeX).",
          items: {
            type: Type.OBJECT,
            properties: {
              label: { type: Type.STRING },
              detail: { type: Type.STRING },
              monthlyText: {
                type: Type.STRING,
                description:
                  "Texto plano exacto con mensual y anual, ej. '10 Bs./mes (o 100 Bs./año)', '50 Bs./mes (o 500 Bs./año)', '0 Bs./mes (0 Bs./año)'.",
              },
            },
            required: ["label", "detail", "monthlyText"],
          },
        },
        aiEnabled: { type: Type.BOOLEAN },
        aiPlanId: {
          type: Type.STRING,
          enum: ["ai-30", "ai-50", "ai-100", "ai-own"],
        },
        inclusions: {
          type: Type.ARRAY,
          description:
            "Lista de 3 a 5 alcances concretos que SÍ incluye esta propuesta según lo conversado.",
          items: { type: Type.STRING },
        },
        exclusions: {
          type: Type.ARRAY,
          description:
            "Lista de 3 a 5 puntos concretos que NO incluye el sistema (ej. facturación electrónica, ticketera térmica, catálogo de fotos).",
          items: { type: Type.STRING },
        },
        blocks: {
          type: Type.ARRAY,
          description:
            "Arreglo COMPLETO de bloques propios del rubro (nunca títulos genéricos como 'Flujo principal'), separando Indispensables y Opcionales, con priceBs entero realista entre 250 y 900.",
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              title: { type: Type.STRING },
              priority: {
                type: Type.STRING,
                enum: ["Indispensable", "Opcional"],
              },
              purpose: { type: Type.STRING },
              priceBs: {
                type: Type.INTEGER,
                minimum: 0,
                maximum: 50000,
                description:
                  "Precio entero simple en bolivianos (ej. 450, 600, 800), sin decimales ni texto.",
              },
              enabled: { type: Type.BOOLEAN },
              catalogSlug: { type: Type.STRING, nullable: true },
            },
            required: ["title", "priority", "purpose", "priceBs", "enabled"],
          },
        },
        phases: {
          type: Type.ARRAY,
          description: "Cronograma de 3 fases con entregables específicos de este proyecto.",
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING },
              name: { type: Type.STRING },
              deliverable: { type: Type.STRING },
              duration: { type: Type.STRING },
            },
            required: ["name", "deliverable", "duration"],
          },
        },
      },
      required: [
        "clientName",
        "sector",
        "city",
        "projectTitle",
        "executiveSummary",
        "blocks",
        "phases",
        "inclusions",
        "exclusions",
      ],
    },
  },
  required: ["replyText", "proposalPatch"],
};

const clampedText = (maxLen: number) =>
  z.string().transform((v) => v.trim().slice(0, maxLen));

const optionalClampedText = (maxLen: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (typeof v === "string" ? v.trim().slice(0, maxLen) : undefined));

const audioExtractionZodSchema = z.object({
  detectedClient: clampedText(80).default("Por confirmar"),
  detectedSector: clampedText(80).default("Por confirmar"),
  needs: z.array(clampedText(240)).max(20).catch([]),
  painPoints: z.array(clampedText(240)).max(20).catch([]),
  openQuestions: z.array(clampedText(240)).max(20).catch([]),
  transcriptExcerpt: clampedText(4000).default(
    "Audio procesado sin transcripción textual adicional."
  ),
  handoffBrief: clampedText(4000).default(""),
});

const copilotProposalPatchZodSchema = z.object({
  clientName: optionalClampedText(80),
  contactName: optionalClampedText(80),
  sector: optionalClampedText(80),
  city: optionalClampedText(80),
  projectTitle: optionalClampedText(120),
  executiveSummary: optionalClampedText(900),
  hostingId: z
    .enum(["web-10", "web-40", "vps-50", "vps-75", "own-0"])
    .nullish()
    .transform((v) => v ?? undefined)
    .catch(undefined),
  hostingOptions: z
    .array(
      z.object({
        label: z
          .string()
          .nullish()
          .transform((v) => (typeof v === "string" ? v.trim().slice(0, 120) : "")),
        detail: z
          .string()
          .nullish()
          .transform((v) => (typeof v === "string" ? v.trim().slice(0, 260) : "")),
        monthlyText: z
          .string()
          .nullish()
          .transform((v) =>
            typeof v === "string"
              ? sanitizePlainCurrencyText(v).slice(0, 80)
              : ""
          ),
      })
    )
    .max(5)
    .transform((arr) =>
      arr.filter((h) => h.label.length > 0 && h.monthlyText.length > 0)
    )
    .nullish()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
  aiEnabled: z.boolean().nullish().transform((v) => (typeof v === "boolean" ? v : undefined)).catch(undefined),
  aiPlanId: z
    .enum(["ai-30", "ai-50", "ai-100", "ai-own"])
    .nullish()
    .transform((v) => v ?? undefined)
    .catch(undefined),
  inclusions: z
    .array(z.string().nullish())
    .max(12)
    .transform((arr) =>
      arr
        .map((s) => (typeof s === "string" ? s.trim().slice(0, 240) : ""))
        .filter(Boolean)
    )
    .nullish()
    .transform((v) => v ?? undefined),
  exclusions: z
    .array(z.string().nullish())
    .max(12)
    .transform((arr) =>
      arr
        .map((s) => (typeof s === "string" ? s.trim().slice(0, 240) : ""))
        .filter(Boolean)
    )
    .nullish()
    .transform((v) => v ?? undefined),
  blocks: z
    .array(
      z.object({
        id: z.string().nullish().optional(),
        enabled: z
          .unknown()
          .transform((v) =>
            typeof v === "boolean" ? v : String(v).trim().toLowerCase() !== "false"
          ),
        priority: z.unknown().transform((v) => normalizePriority(v)),
        title: z
          .string()
          .nullish()
          .transform((v) => (typeof v === "string" ? v.trim().slice(0, 120) : "")),
        purpose: z
          .string()
          .nullish()
          .transform((v) =>
            typeof v === "string" && v.trim()
              ? v.trim().slice(0, 500)
              : "Módulo funcional adaptado al flujo del cliente."
          ),
        priceBs: z
          .unknown()
          .transform((v) => Math.max(0, Math.min(50000, Math.round(Number(v) || 0)))),
        catalogSlug: z
          .string()
          .nullish()
          .transform((v) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 80) : null)),
      })
    )
    .max(30)
    .transform((arr) =>
      arr
        .filter((item) => item.title.length > 0)
        .map((item, idx) => ({
          id: slugifyProposalItemId(item.id, item.title, "block", idx),
          enabled: item.enabled,
          priority: item.priority,
          title: item.title,
          purpose: item.purpose,
          priceBs: item.priceBs,
          catalogSlug: item.catalogSlug,
        }))
    )
    .nullish()
    .transform((v) => v ?? undefined),
  phases: z
    .array(
      z.object({
        id: z.string().nullish().optional(),
        name: z
          .string()
          .nullish()
          .transform((v) => (typeof v === "string" ? v.trim().slice(0, 120) : "")),
        deliverable: z
          .string()
          .nullish()
          .transform((v) =>
            typeof v === "string" && v.trim()
              ? v.trim().slice(0, 320)
              : "Entrega y validación funcional."
          ),
        duration: z
          .string()
          .nullish()
          .transform((v) =>
            typeof v === "string" && v.trim()
              ? v.trim().slice(0, 60)
              : "3–5 días hábiles"
          ),
      })
    )
    .max(12)
    .transform((arr) =>
      arr
        .filter((item) => item.name.length > 0)
        .map((item, idx) => ({
          id: slugifyProposalItemId(item.id, item.name, "ph", idx),
          name: item.name,
          deliverable: item.deliverable,
          duration: item.duration,
        }))
    )
    .nullish()
    .transform((v) => v ?? undefined),
});

const copilotResponseZodSchema = z.object({
  replyText: z
    .string()
    .transform((v) => sanitizePlainCurrencyText(v).slice(0, 3500))
    .refine(
      (v) => v.length > 0,
      "La respuesta textual de la IA llegó vacía."
    ),
  memoryNote: z
    .string()
    .transform((v) => sanitizePlainCurrencyText(v).slice(0, 220))
    .nullish()
    .catch(undefined),
  actions: z
    .array(
      z.object({
        id: clampedText(60).transform((v) => v || "act"),
        label: clampedText(80),
        actionType: z
          .enum([
            "add_roles",
            "set_hosting_50",
            "set_hosting_75",
            "set_basic_only",
            "plain_language",
            "add_phases",
            "add_ai",
            "send_prompt",
          ])
          .catch("send_prompt"),
        messageText: clampedText(400).nullish().catch(undefined),
      })
    )
    .max(6)
    .transform((arr) =>
      arr
        .filter((a) => a.label.length > 0)
        .map((a) => ({
          id: a.id,
          label: a.label,
          actionType: a.actionType,
          messageText: a.messageText || undefined,
        }))
    )
    .nullish()
    .catch(undefined),
  proposalPatch: copilotProposalPatchZodSchema.nullish(),
});

const INTERNAL_OPTIONAL_MVP_DEMOTE_RE =
  /\b(roles?\s+granulares|permisos?\s+por\s+perfil|comisi[oó]n(?:es)?|impresi[oó]n\s+t[eé]rmica|tickets?\s+t[eé]rmicos?|80\s*mm|dashboard|gr[aá]ficos?\s+gerenciales?|m[eé]tricas?\s+mensuales?|exportaci[oó]n\s+(?:a\s+)?(?:excel|word|pdf)|reportes?\s+exportables?|excel\s*\/?\s*(?:word|pdf))\b/i;

const INTERNAL_CRITICAL_LEVEL4_RE =
  /\b(facturaci[oó]n\s+electr[oó]nica|impuestos\s+nacionales|\bsiat\b|api\s+bancaria|pasarela\s+de\s+pagos?|verificaci[oó]n\s+autom[aá]tica\s+de\s+pagos?|qr\s+autom[aá]tico|cobro\s+en\s+tiempo\s+real|booking|airbnb|\berps?\b|biom[eé]trico|rayos\s*x)\b/i;

const INTERNAL_CRITICAL_SIN_RE = /\bSIN\b/;

const INTERNAL_WIDE_SCOPE_RE =
  /\b(multi[-\s]?almac[eé]n|traspasos?\s+entre\s+(?:almacenes|sucursales)|multi[-\s]?sede|multi[-\s]?sucursal|m[uú]ltiples?\s+(?:sucursales|sedes|almacenes))\b/i;

function stripInternalNegations(text: string): string {
  return text
    .replace(
      /\b(?:sin|no\s+incluye|no\s+requiere|no\s+usa)\s+(?:api(?:\s+bancaria)?|pasarela(?:\s+de\s+pagos?)?|facturaci[oó]n(?:\s+electr[oó]nica)?|impuestos\s+nacionales|SIN|booking|airbnb|erp|biom[eé]trico|rayos\s*x|multi[-\s]?sucursal|multi[-\s]?almac[eé]n)\b/gi,
      " "
    )
    .replace(/\s{2,}/g, " ");
}

type InternalBlockItem = {
  id: string;
  enabled: boolean;
  priority: "Indispensable" | "Opcional";
  title: string;
  purpose: string;
  priceBs: number;
  catalogSlug: string | null;
};

/**
 * Fuerza la arquitectura MVP-First en el cotizador interno:
 * - Solo 3 o 4 módulos mínimos permanecen en Indispensable (1.200–1.800 Bs. típico).
 * - Roles granulares, Comisiones, Impresión térmica 80 mm y Dashboard/Excel pasan a Opcional.
 */
function enforceInternalMvpFirstBlocks(
  blocks: InternalBlockItem[],
  category: ProposalTemplateCategory
): InternalBlockItem[] {
  if (category === "web" || blocks.length <= 4) {
    return blocks;
  }

  const next = blocks.map((b) => ({ ...b }));
  const countIndispensable = () =>
    next.filter((b) => b.priority === "Indispensable").length;

  if (countIndispensable() > 4) {
    // 1. Reclasificar primero los típicos módulos de valor/expansión
    for (let i = next.length - 1; i >= 0 && countIndispensable() > 4; i -= 1) {
      const b = next[i];
      if (b.priority !== "Indispensable") continue;
      if (INTERNAL_OPTIONAL_MVP_DEMOTE_RE.test(`${b.title} ${b.purpose}`)) {
        next[i] = { ...b, priority: "Opcional", enabled: false };
      }
    }
  }

  // 2. Si aún quedan > 4 Indispensable, mover los excedentes finales (no base) a Opcional
  for (let i = next.length - 1; i >= 1 && countIndispensable() > 4; i -= 1) {
    const b = next[i];
    if (b.priority !== "Indispensable") continue;
    next[i] = { ...b, priority: "Opcional", enabled: false };
  }

  // Asegurar que todos los Indispensable queden activos
  return next.map((b) =>
    b.priority === "Indispensable" ? { ...b, enabled: true } : b
  );
}

/**
 * Alinea las fases internas sin disparar "25 a 40 días hábiles" salvo que exista
 * realmente Facturación SIN, API bancaria u otra integración crítica Nivel 4.
 */
function alignInternalPhasesWithRealScope<
  T extends { id: string; name: string; deliverable: string; duration: string }
>(
  phases: T[],
  category: ProposalTemplateCategory,
  blocks: Array<{
    id?: string;
    title: string;
    purpose: string;
    priceBs: number;
  }>
): T[] {
  let tier: ComplexityDurationTier = "standard";

  if (category === "web") {
    tier = "web";
  } else {
    const hasRealLevel4 = blocks.some((b) => {
      const positiveText = stripInternalNegations(`${b.title} ${b.purpose}`);
      return (
        INTERNAL_CRITICAL_LEVEL4_RE.test(positiveText) ||
        INTERNAL_CRITICAL_SIN_RE.test(positiveText)
      );
    });

    if (hasRealLevel4) {
      tier = "advanced";
    } else {
      const completeTotal = blocks.reduce(
        (acc, b) => acc + Number(b.priceBs || 0),
        0
      );
      const hasMultiBranch = blocks.some((b) => {
        const positiveText = stripInternalNegations(`${b.title} ${b.purpose}`);
        return INTERNAL_WIDE_SCOPE_RE.test(positiveText);
      });

      tier =
        blocks.length >= 6 || completeTotal > 2500 || hasMultiBranch
          ? "relational"
          : "standard";
    }
  }

  const refPhases = getDefaultPhases(category, tier);
  const source =
    phases.length > 0
      ? phases.slice(0, 3)
      : refPhases.map((p, idx) => ({
          id: `ph-${idx + 1}`,
          name: p.name,
          deliverable: p.detail,
          duration: p.duration,
        }));

  return source.map((ph, idx) => {
    const ref = refPhases[idx] ?? refPhases[refPhases.length - 1];
    let deliverable = ph.deliverable;
    if (
      tier !== "advanced" &&
      /\b(contratos?\s+de\s+api\s+externas?|certificaci[oó]n\s+funcional|entornos?\s+de\s+prueba\s+y\s+contratos)\b/i.test(
        deliverable
      )
    ) {
      deliverable = ref.detail;
    }
    return {
      ...ph,
      deliverable,
      duration: ref.duration,
    } as T;
  });
}

function resolveAudioMimeType(file: File): string | null {
  const rawMime = (file.type || "").split(";")[0].trim().toLowerCase();
  if (rawMime.startsWith("audio/")) {
    return rawMime === "audio/mp3" ? "audio/mpeg" : rawMime;
  }
  const ext = file.name.split(".").pop()?.trim().toLowerCase() ?? "";
  return AUDIO_EXTENSION_TO_MIME[ext] ?? null;
}

function parseModelJsonRaw(rawText: string | undefined): unknown {
  const cleaned = (rawText ?? "")
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!cleaned) {
    throw new Error("El modelo devolvió una respuesta vacía.");
  }
  return JSON.parse(cleaned) as unknown;
}

function buildDynamicSystemInstruction(params: {
  proposal: ProposalRecord;
  catalogModules: CatalogModuleSummary[];
  knownClients: KnownClientSummary[];
}): string {
  const { proposal, catalogModules, knownClients } = params;

  const catalogBlock =
    catalogModules.length > 0
      ? catalogModules
          .map(
            (m) =>
              `- [${m.slug}] ${m.name}: ${m.commercialDescription.slice(0, 120)} | Ref Bs.: ${JSON.stringify(
                m.tiersPricing
              )}`
          )
          .join("\n")
      : "- (Sin módulos en catálogo; diseña bloques a medida en Bs.)";

  const clientsBlock =
    knownClients.length > 0
      ? knownClients
          .map(
            (c) =>
              `- ${c.businessName} | ${c.rubro} | ${c.cityDepartment || "Bolivia"} | ${c.systemType} | ${c.hostingMode} (${c.monthlyHostingBs} Bs./mes)`
          )
          .join("\n")
      : "- (Sin clientes previos)";

  const recentMessages = proposal.messages
    .slice(-6)
    .map(
      (m) =>
        `[${m.time}] ${m.sender.toUpperCase()}: ${m.text.slice(0, 350)}`
    )
    .join("\n");

  const currentProposalSnapshot = {
    code: proposal.code,
    clientName: proposal.clientName,
    contactName: proposal.contactName,
    sector: proposal.sector,
    city: proposal.city,
    projectTitle: proposal.projectTitle,
    executiveSummary: proposal.executiveSummary.slice(0, 320),
    hostingId: proposal.hostingId,
    aiEnabled: proposal.aiEnabled,
    aiPlanId: proposal.aiPlanId,
    targetBudgetBs: proposal.targetBudgetBs,
    blocks: proposal.blocks.map((b) => ({
      id: b.id,
      enabled: b.enabled,
      priority: b.priority,
      title: b.title,
      priceBs: b.priceBs,
    })),
    phases: proposal.phases,
    inclusions: proposal.inclusions ?? [],
    exclusions: proposal.exclusions ?? [],
  };

  return `Eres el Copiloto Preventa Senior de **MoopCode** (Bolivia, moneda: Bs.). Redactas propuestas comerciales a medida para dueños de micro y pequeñas empresas que no saben programación.

CATÁLOGO (solo referencia):
${catalogBlock}

CLIENTES REALES (memoria):
${clientsBlock}

HOSPEDAJE (${HOSTING_OPTIONS.map((h) => `${h.id}=${h.feeBs} Bs./mes (o ${h.annualFeeBs} Bs./año)`).join(", ")}) · PLANES IA (${AI_PLAN_OPTIONS.map((p) => `${p.id}=${p.feeBs} Bs./mes`).join(", ")}).

REGLAS ESTRICTAS DE CRITERIO COMERCIAL Y AHORRO (JSON conciso <= 950 tokens):
- **Fidelidad operativa estricta:** Nunca resumas de más ni omitas detalles concretos dichos en la charla (ej. tallas S–XXL/niño, pagos efectivo/QR, logo y QR en recibo por WhatsApp, roles que nunca ven precios ni saldos). Esos detalles exactos DEBEN aparecer en el \`purpose\` del módulo correspondiente y en \`executiveSummary\`.
- **No devuelvas totales** (\`total\`, \`basicTotal\`, \`recommendedTotal\`, \`completeTotal\`); el sistema calcula los totales desde \`blocks\`. Tu \`memoryNote\` nunca debe inventar un monto total distinto a la suma real de módulos activos.
${PLAIN_CURRENCY_RULE}

${WEB_PRICING_RULES}

${SYSTEM_PRICING_RULES}

${AI_CONSULTATIVE_RULE}
- **Regla estricta MVP-First interna:** Aunque el texto del administrador liste 6 o 7 requerimientos como "indispensables", separa en \`Indispensable\` SOLO los **3 o 4 flujos mínimos para operar** (\`1.200 a 1.800 Bs.\` en sistemas operativos sin Nivel 4) y pasa *Roles granulares*, *Comisiones*, *Impresión térmica 80 mm* y *Dashboard/Excel* a \`Opcional\` (\`+ Bs.\`), respetando la escala N1: \`150–300\`, N2: \`250–400\`, N3: \`450–650\`, N4: \`700–1.300+ Bs.\`.
- **Cronograma interno exacto:** usa \`16 a 24 días hábiles\` para sistemas amplios sin integraciones Nivel 4, \`10 a 15 días hábiles\` para sistemas simples, y reserva \`25 a 40 días hábiles\` EXCLUSIVAMENTE cuando exista Facturación SIN o API bancaria.
- **Exclusiones web obligatorias cuando sea página web / landing:** (1) Registro anual de dominio propio (.com / .bo) pagado aparte al proveedor, (2) Correo corporativo (se coordina aparte), (3) Sesión fotográfica profesional, redacción de textos o carga continua de contenido, (4) Pasarelas de pago automáticas con tarjeta (si el cliente cobra por QR o WhatsApp).
- **Hospedaje:** elige únicamente \`hostingId\` acorde al proyecto (\`web-10\` web simple, \`web-40\` web con panel/reservas, \`vps-50\` sistema estándar, \`vps-75\` sistema prioritario, \`own-0\` propio); el sistema genera las 3 modalidades exactas de hospedaje (mensual y anual en texto plano) y los planes de IA desde plantilla determinista.
- \`replyText\`: máx. 2 párrafos cortos confirmando lo actualizado + 2 o 3 preguntas consultivas breves (seguridad/acceso, trazabilidad/reportes, celular/PC e IA).
- \`clientName\`, \`contactName\`, \`city\`, \`sector\`: dato puntual (máx. 60 chars, sin notas). \`projectTitle\`: nombre comercial específico (máx. 90 chars).
- \`executiveSummary\` (1 párrafo de 3–4 líneas): PROHIBIDO frases plantilla. Nombra el problema real del cliente, los flujos específicos acordados y el beneficio práctico.
- Redacta cada \`purpose\` en **2 líneas claras y vendibles** (sin jerga técnica), enfocadas en el beneficio práctico y el error que evita. Si no existe en catálogo, créalo a medida (\`catalogSlug: null\`).
- \`phases\`: adapta las 3 fases con entregables específicos de este proyecto (1 línea por fase).
- \`inclusions\` y \`exclusions\` (3–5 puntos breves c/u): personaliza "Sí incluye" y pon en \`exclusions\` lo descartado en el chat (y las 4 exclusiones web cuando sea página web/landing).
- Si el cliente solicita IA, pon \`aiEnabled: true\` y define \`aiPlanId\`. Nunca devuelvas \`whatsappNumber\`.

ESTADO ACTUAL (${proposal.code}):
${JSON.stringify(currentProposalSnapshot)}

ÚLTIMOS 6 MENSAJES:
${recentMessages || "(Inicio)"}

Responde únicamente el JSON del schema.`;
}

export async function POST(request: Request) {
  let supabase;

  try {
    const auth = await requireQuoterAdmin();
    supabase = auth.supabase;
  } catch (authError) {
    const message =
      authError instanceof Error
        ? authError.message
        : "Acceso no autorizado.";
    const status = message.includes("Sesión") ? 401 : 403;
    return NextResponse.json({ success: false, error: message }, { status });
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Falta configurar GEMINI_API_KEY en .env.local del servidor para activar el Copiloto IA.",
      },
      { status: 503 }
    );
  }

  const chatModel =
    process.env.GEMINI_MODEL_CHAT?.trim() || "gemini-3.5-flash-lite";
  const audioModel =
    process.env.GEMINI_MODEL_AUDIO?.trim() || "gemini-3.1-flash-lite";

  async function invokeCopilotChat(
    ai: GoogleGenAI,
    modelName: string,
    systemInstruction: string,
    userPrompt: string
  ) {
    console.log("[quoter/api/chat] Using model:", modelName);
    const response = await ai.models.generateContent({
      model: modelName,
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      config: {
        systemInstruction,
        temperature: 0.4,
        maxOutputTokens: 2048,
        responseMimeType: "application/json",
        responseSchema: COPILOT_RESPONSE_SCHEMA,
      },
    });

    const finishReason = response.candidates?.[0]?.finishReason;
    const rawText = response.text ?? "";

    if (process.env.NODE_ENV === "development") {
      console.info("[quoter/api/chat] Chat token audit:", {
        model: modelName,
        finishReason,
        promptTokenCount: response.usageMetadata?.promptTokenCount ?? 0,
        candidatesTokenCount: response.usageMetadata?.candidatesTokenCount ?? 0,
        thoughtsTokenCount: response.usageMetadata?.thoughtsTokenCount ?? 0,
        totalTokenCount: response.usageMetadata?.totalTokenCount ?? 0,
        rawPreview: rawText.slice(0, 300),
      });
    }

    if (finishReason === "MAX_TOKENS") {
      console.error("[quoter/api/chat] MAX_TOKENS tail:", rawText.slice(-400));
    }

    return { finishReason, rawText };
  }

  let quoteId = "";
  let operatorMessageText = "";
  let audioFile: File | null = null;
  let audioMimeType: string | null = null;

  console.log("[quoter/api/chat] Using model:", chatModel);

  try {
    const contentType = request.headers.get("content-type") ?? "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const rawQuoteId = String(formData.get("quoteId") ?? "").trim();
      const rawText = String(formData.get("message") ?? "").trim();
      const maybeAudio = formData.get("audio");

      const idCheck = z
        .string()
        .uuid("Identificador de conversación inválido.")
        .safeParse(rawQuoteId);
      if (!idCheck.success) {
        return NextResponse.json(
          {
            success: false,
            error:
              idCheck.error.issues[0]?.message ??
              "Identificador de conversación inválido.",
          },
          { status: 400 }
        );
      }
      quoteId = idCheck.data;

      if (maybeAudio instanceof File && maybeAudio.size > 0) {
        if (maybeAudio.size > MAX_AUDIO_BYTES) {
          return NextResponse.json(
            {
              success: false,
              error: "El archivo de audio supera el límite de 20 MB.",
            },
            { status: 400 }
          );
        }
        const resolvedMime = resolveAudioMimeType(maybeAudio);
        if (!resolvedMime) {
          return NextResponse.json(
            {
              success: false,
              error:
                "Formato de audio no compatible. Usa .ogg, .mp3, .m4a, .wav o .webm.",
            },
            { status: 400 }
          );
        }
        audioFile = maybeAudio;
        audioMimeType = resolvedMime;
      }

      operatorMessageText = rawText;

      if (!audioFile && !operatorMessageText) {
        return NextResponse.json(
          {
            success: false,
            error: "Envía un mensaje de texto o adjunta un audio del cliente.",
          },
          { status: 400 }
        );
      }
    } else {
      const body = (await request.json()) as unknown;
      const parsed = jsonChatSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          {
            success: false,
            error:
              parsed.error.issues[0]?.message ?? "Solicitud de chat inválida.",
          },
          { status: 400 }
        );
      }
      quoteId = parsed.data.quoteId;
      operatorMessageText = parsed.data.message;
    }

    const [quoteRes, contextRes] = await Promise.all([
      fetchSingleQuoteRow(supabase, quoteId),
      loadCatalogAndClientsContext(supabase),
    ]);

    if (quoteRes.errorMessage) {
      return NextResponse.json(
        {
          success: false,
          error: quoteRes.errorMessage,
        },
        { status: quoteRes.migrationMissing ? 409 : 500 }
      );
    }

    if (!quoteRes.row) {
      return NextResponse.json(
        {
          success: false,
          error: "No encontramos esa conversación en quotes_history.",
        },
        { status: 404 }
      );
    }

    if (contextRes.contextError) {
      return NextResponse.json(
        { success: false, error: contextRes.contextError },
        { status: 500 }
      );
    }

    const currentProposal = mapDbRowToProposal(quoteRes.row);
    const ai = new GoogleGenAI({ apiKey });

    let audioSummary: AudioTranscriptionSummary | undefined;
    let promptForChatModel = operatorMessageText;

    if (audioFile && audioMimeType) {
      const bytes = await audioFile.arrayBuffer();
      const base64Audio = Buffer.from(bytes).toString("base64");

      const audioPromptText = [
        "Eres analista de requerimientos de MoopCode (Bolivia).",
        "Escucha cuidadosamente este audio de WhatsApp de un cliente o del operador sobre un proyecto de software.",
        operatorMessageText
          ? `Nota adicional del operador al subir el audio: "${operatorMessageText}".`
          : "",
        "Transcribe fielmente lo esencial en español y extrae: cliente/negocio detectado, rubro, necesidades funcionales, dolores actuales y dudas pendientes por aclarar.",
      ]
        .filter(Boolean)
        .join("\n");

      const audioResponse = await ai.models.generateContent({
        model: audioModel,
        contents: [
          {
            role: "user",
            parts: [
              {
                inlineData: {
                  mimeType: audioMimeType,
                  data: base64Audio,
                },
              },
              { text: audioPromptText },
            ],
          },
        ],
        config: {
          temperature: 0.2,
          maxOutputTokens: 1200,
          responseMimeType: "application/json",
          responseSchema: AUDIO_EXTRACTION_SCHEMA,
        },
      });

      const audioFinishReason = audioResponse.candidates?.[0]?.finishReason;
      const rawAudioText = audioResponse.text ?? "";
      if (process.env.NODE_ENV === "development") {
        console.info("[quoter/api/chat] Audio token audit:", {
          model: audioModel,
          finishReason: audioFinishReason,
          promptTokenCount: audioResponse.usageMetadata?.promptTokenCount ?? 0,
          candidatesTokenCount:
            audioResponse.usageMetadata?.candidatesTokenCount ?? 0,
          totalTokenCount: audioResponse.usageMetadata?.totalTokenCount ?? 0,
          rawPreview: rawAudioText.slice(0, 300),
        });
      }

      if (audioFinishReason === "MAX_TOKENS") {
        return NextResponse.json(
          {
            success: false,
            error:
              "La transcripción del audio fue demasiado larga y se cortó. Envía un audio más breve o acompáñalo de un resumen.",
          },
          { status: 422 }
        );
      }

      let parsedAudioRaw: unknown;
      console.log("[quoter/api/chat] Using model:", chatModel);

  try {
        parsedAudioRaw = parseModelJsonRaw(rawAudioText);
      } catch (audioParseErr) {
        console.error(
          "[quoter/api/chat] Error parseando JSON de audio:",
          audioParseErr,
          "finishReason:",
          audioResponse.candidates?.[0]?.finishReason
        );
        return NextResponse.json(
          {
            success: false,
            error:
              "La transcripción del audio llegó incompleta o con formato inválido. Pulsa Reintentar.",
          },
          { status: 502 }
        );
      }

      const audioValidated = audioExtractionZodSchema.safeParse(parsedAudioRaw);
      if (!audioValidated.success) {
        return NextResponse.json(
          {
            success: false,
            error:
              "No pudimos validar el resumen extraído del audio. Pulsa Reintentar.",
          },
          { status: 502 }
        );
      }

      const extracted = audioValidated.data;

      audioSummary = {
        fileName: audioFile.name || "audio-whatsapp.ogg",
        detectedClient: extracted.detectedClient || "Por confirmar",
        detectedSector: extracted.detectedSector || "Por confirmar",
        needs: extracted.needs,
        painPoints: extracted.painPoints,
        openQuestions: extracted.openQuestions,
        transcriptExcerpt: extracted.transcriptExcerpt,
      };

      const handoffBrief =
        extracted.handoffBrief || audioSummary.transcriptExcerpt;

      promptForChatModel = [
        operatorMessageText
          ? `Mensaje del operador: ${operatorMessageText}`
          : "El operador adjuntó un audio de WhatsApp del cliente.",
        `--- RESUMEN DE AUDIO PROCESADO (${audioSummary.fileName}) ---`,
        `Cliente detectado: ${audioSummary.detectedClient}`,
        `Rubro detectado: ${audioSummary.detectedSector}`,
        `Necesidades detectadas: ${audioSummary.needs.join("; ") || "Por definir"}`,
        `Dolores expresados: ${audioSummary.painPoints.join("; ") || "Ninguno explícito"}`,
        `Dudas detectadas: ${audioSummary.openQuestions.join("; ") || "Ninguna explícita"}`,
        `Síntesis y transcripción: ${handoffBrief}`,
        "Actualiza la propuesta (cliente, rubro, título, resumen, módulos indispensables y opcionales con precios en Bs., fases, SQL y Prompt Maestro) y responde al operador señalando qué quedó listo y qué preguntas clave faltan definir.",
      ].join("\n");
    }

    const systemInstruction = buildDynamicSystemInstruction({
      proposal: currentProposal,
      catalogModules: contextRes.catalogModules,
      knownClients: contextRes.knownClients,
    });

    const { finishReason, rawResponseText } = await (async () => {
      const firstAttempt = await invokeCopilotChat(
        ai,
        chatModel,
        systemInstruction,
        promptForChatModel
      );
      if (
        firstAttempt.finishReason === "MAX_TOKENS" &&
        chatModel !== "gemini-3.5-flash-lite"
      ) {
        const fallbackAttempt = await invokeCopilotChat(
          ai,
          "gemini-3.5-flash-lite",
          systemInstruction,
          promptForChatModel
        );
        return {
          finishReason: fallbackAttempt.finishReason,
          rawResponseText: fallbackAttempt.rawText,
        };
      }
      return {
        finishReason: firstAttempt.finishReason,
        rawResponseText: firstAttempt.rawText,
      };
    })();

    if (finishReason === "MAX_TOKENS") {
      return NextResponse.json(
        {
          success: false,
          error:
            "La respuesta fue demasiado larga y se cortó. Intenta pedir el cambio en partes más cortas.",
        },
        { status: 422 }
      );
    }

    let parsedCopilotRaw: unknown;
    try {
      parsedCopilotRaw = parseModelJsonRaw(rawResponseText);
    } catch (jsonErr) {
      console.error(
        "[quoter/api/chat] Respuesta JSON inválida de Gemini:",
        jsonErr,
        "finishReason:",
        finishReason
      );
      return NextResponse.json(
        {
          success: false,
          error:
            "La respuesta de la IA llegó con formato JSON inválido y no se guardó en la base de datos. Pulsa Reintentar.",
        },
        { status: 502 }
      );
    }

    const copilotValidated =
      copilotResponseZodSchema.safeParse(parsedCopilotRaw);
    if (!copilotValidated.success) {
      console.error(
        "[quoter/api/chat] Validación Zod fallida en respuesta de Gemini:",
        copilotValidated.error.issues
      );
      return NextResponse.json(
        {
          success: false,
          error:
            "La estructura devuelta por la IA no pasó la validación y no se guardó en la base de datos. Pulsa Reintentar.",
        },
        { status: 502 }
      );
    }

    const copilotResult = copilotValidated.data;
    const patch = copilotResult.proposalPatch ?? undefined;

    if (process.env.NODE_ENV === "development") {
      console.log("[quoter/api/chat] Patch aplicado:", {
        keys: patch ? Object.keys(patch) : [],
        blocksCount: patch?.blocks?.length ?? 0,
        executiveSummaryPreview: patch?.executiveSummary?.slice(0, 60),
      });
    }

    const now = new Date();
    const operatorMsg: ChatMessage = {
      id: `u-${now.getTime()}`,
      sender: "operator",
      time: formatBoliviaTime(now),
      text:
        operatorMessageText ||
        `Audio adjunto: ${audioFile?.name ?? "nota de voz"}`,
      audioSummary,
    };

    const copilotMsg: ChatMessage = {
      id: `c-${now.getTime() + 1}`,
      sender: "copilot",
      time: formatBoliviaTime(now),
      text: copilotResult.replyText,
      memoryNote: copilotResult.memoryNote || undefined,
      actions:
        copilotResult.actions && copilotResult.actions.length > 0
          ? copilotResult.actions
          : undefined,
    };

    const lastCopilotMsg =
      [...currentProposal.messages]
        .reverse()
        .find((m) => m.sender === "copilot")?.text ?? null;
    const combinedInputForAiCheck = [
      operatorMessageText,
      audioSummary?.transcriptExcerpt ?? "",
      ...(audioSummary?.needs ?? []),
    ]
      .filter(Boolean)
      .join(" ");

    const aiAllowed = didClientRequestOrAcceptAi({
      userMessage: combinedInputForAiCheck,
      lastAssistantMessage: lastCopilotMsg,
      previouslyHadAi:
        currentProposal.aiEnabled ||
        hasSelectedAiModule(currentProposal.blocks),
    });

    const rawPatch = copilotResult.proposalPatch ?? undefined;
    let normalizedPatch = rawPatch;

    if (rawPatch) {
      const effectiveCategory = detectInternalProposalCategory({
        hostingId: rawPatch.hostingId ?? currentProposal.hostingId,
        projectTitle: rawPatch.projectTitle ?? currentProposal.projectTitle,
      });

      let nextBlocks = rawPatch.blocks;
      if (Array.isArray(nextBlocks) && nextBlocks.length > 0) {
        const blocksRespectingAi = aiAllowed
          ? nextBlocks
          : nextBlocks.filter((b) => !isAiProposalModule(b));

        if (blocksRespectingAi.length > 0) {
          const mvpBlocks = enforceInternalMvpFirstBlocks(
            blocksRespectingAi,
            effectiveCategory
          );
          nextBlocks = ensureDistinctOptionalSelection(mvpBlocks, "enabled", {
            allowAllOn: userExplicitlyRequestsAllOptionals(
              combinedInputForAiCheck
            ),
            allowAllOff: userExplicitlyRequestsBasicOnly(
              combinedInputForAiCheck
            ),
          });
        }
      }

      const effectiveBlocks =
        Array.isArray(nextBlocks) && nextBlocks.length > 0
          ? nextBlocks
          : currentProposal.blocks;

      const basePhases =
        Array.isArray(rawPatch.phases) && rawPatch.phases.length > 0
          ? rawPatch.phases
          : getDefaultPhases(effectiveCategory).map((p, idx) => ({
              id: `ph-${idx + 1}`,
              name: p.name,
              deliverable: p.detail,
              duration: p.duration,
            }));

      const alignedPhases = alignInternalPhasesWithRealScope(
        basePhases,
        effectiveCategory,
        effectiveBlocks
      );

      normalizedPatch = {
        ...rawPatch,
        aiEnabled: aiAllowed
          ? rawPatch.aiEnabled ?? hasSelectedAiModule(effectiveBlocks)
          : false,
        blocks: nextBlocks,
        phases: alignedPhases,
      };
    }

    const merged = mergeProposalPatch(currentProposal, normalizedPatch);

    const extraNote = audioSummary
      ? `\n[${formatBoliviaTime(now)} Audio ${audioSummary.fileName}] ${audioSummary.transcriptExcerpt}`
      : `\n[${formatBoliviaTime(now)}] ${operatorMessageText}`;

    const updatedProposal: ProposalRecord = {
      ...merged,
      rawMeetingNotes: `${currentProposal.rawMeetingNotes}${extraNote}`.trim(),
      messages: [...currentProposal.messages, operatorMsg, copilotMsg],
    };

    const dbPayload = buildQuotesHistoryDbPayload(updatedProposal);
    const saveRes = await supabase
      .from("quotes_history")
      .update(dbPayload)
      .eq("id", updatedProposal.id)
      .select("id")
      .maybeSingle();

    if (saveRes.error) {
      if (isMissingMigrationColumnError(saveRes.error)) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Ejecuta primero la migración 202612250001_quoter_chat_state.sql en Supabase para guardar respuestas del Copiloto IA.",
          },
          { status: 409 }
        );
      }
      return NextResponse.json(
        {
          success: false,
          error: `No se pudo actualizar quotes_history: ${saveRes.error.message}`,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      proposal: updatedProposal,
      audioSummary: audioSummary ?? null,
    });
  } catch (err) {
    console.error("[quoter/api/chat] Error procesando Copiloto IA:", err);
    const message =
      err instanceof Error
        ? err.message
        : "No se pudo completar la respuesta del Copiloto IA.";
    return NextResponse.json({ success: false, error: message }, { status: 502 });
  }
}
