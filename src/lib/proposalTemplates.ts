import type { QuoterModule, QuoterProposal } from "./quoterClient";

export type ProposalTemplateCategory = "web" | "sistema" | "idea";

export const SCOPE_CHANGE_CLAUSE_LABEL =
  "Cambios o extras durante el desarrollo:";
export const SCOPE_CHANGE_CLAUSE_TEXT =
  "Cualquier función, pantalla o integración adicional solicitada fuera del alcance aprobado se evaluará aparte y podrá ajustar el monto total y el plazo de entrega (previa aprobación del cliente).";

export interface FutureExpansionItem {
  label: string;
  detail: string;
}

export const FUTURE_EXPANSION_ITEMS: FutureExpansionItem[] = [
  {
    label: "Flujos básicos (desde 150 Bs.):",
    detail: "formularios simples, catálogos o vistas informativas.",
  },
  {
    label: "Flujos estándar (desde 250 Bs.):",
    detail: "pantallas operativas con reglas, reportes o exportaciones.",
  },
  {
    label: "Flujos complejos (desde 450 Bs.):",
    detail:
      "procesos con mayor lógica, inventarios, agenda o cobranzas.",
  },
  {
    label: "Nuevas secciones, módulos completos o integraciones externas:",
    detail: "se cotizan según el alcance y la complejidad técnica.",
  },
];

export type ComplexityDurationTier =
  | "web"
  | "standard"
  | "relational"
  | "advanced";

export function cleanPlainPrice(text: string): string {
  const cleaned = String(text ?? "")
    .replace(/\\tilde\{\s*n\s*\}/g, "ñ")
    .replace(/\tilde\{\s*n\s*\}/g, "ñ")
    .replace(/\\tilde\{\s*N\s*\}/g, "Ñ")
    .replace(/\tilde\{\s*N\s*\}/g, "Ñ")
    .replace(/\\overline\{\s*n\s*\}/g, "ñ")
    .replace(/\overline\{\s*n\s*\}/g, "ñ")
    .replace(/\\overline\{\s*N\s*\}/g, "Ñ")
    .replace(/\overline\{\s*N\s*\}/g, "Ñ")
    .replace(/\\~\{\s*n\s*\}/g, "ñ")
    .replace(/\\~\{\s*N\s*\}/g, "Ñ")
    .replace(/\\~n/g, "ñ")
    .replace(/\\~N/g, "Ñ")
    .replace(
      /\\(?:text|mathrm|mathbf|left|right|displaystyle)\{([^}]*)\}/g,
      "$1"
    )
    .replace(/\\(?:left|right|displaystyle)/g, "")
    .replace(/\\[,;! ]/g, " ")
    .replace(/\\\$/g, "")
    .replace(/\$/g, "")
    .replace(/[{}]/g, "")
    .replace(/~/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+\)/g, ")")
    .replace(/\(\s+/g, "(")
    .replace(/\s{2,}/g, " ")
    .trim();

  let balanced = cleaned;
  const opens = (balanced.match(/\(/g) ?? []).length;
  const closes = (balanced.match(/\)/g) ?? []).length;
  if (opens !== closes) {
    balanced = balanced.replace(/[()]/g, "").replace(/\s{2,}/g, " ").trim();
  }

  if (/^Bs\.\/mes$/i.test(balanced)) {
    return "0 Bs./mes";
  }

  return balanced;
}

export interface AiConsumptionPlanItem {
  label: string;
  detail: string;
  monthlyText: string;
}

export const AI_CONSUMPTION_PLANS: AiConsumptionPlanItem[] = [
  {
    label: "Plan IA Ligero",
    detail: "Uso puntual diario y consultas básicas.",
    monthlyText: "30 Bs./mes",
  },
  {
    label: "Plan IA Estándar",
    detail: "Uso frecuente de negocio en equipo.",
    monthlyText: "50 Bs./mes",
  },
  {
    label: "Plan IA Intensivo",
    detail: "Alto volumen de mensajes o resúmenes.",
    monthlyText: "100 Bs./mes",
  },
  {
    label: "Cuenta / API propia del cliente",
    detail: "Sin intermediación; el cliente paga directo al proveedor.",
    monthlyText: "0 Bs./mes",
  },
];

const AI_MODULE_PATTERN =
  /\b(ia|inteligencia artificial|asistente inteligente|automatizaci[oó]n con ia|chatbot)\b/i;

export function isAiProposalModule(item: {
  id?: string;
  name?: string;
  title?: string;
}): boolean {
  const id = String(item.id ?? "");
  if (id === "b-ai-assistant" || /(^|[-_])(ai|ia)([-_]|$)/i.test(id)) {
    return true;
  }
  const label = `${item.name ?? ""} ${item.title ?? ""}`;
  return AI_MODULE_PATTERN.test(label);
}

export function hasSelectedAiModule(
  items: Array<{
    id?: string;
    name?: string;
    title?: string;
    selected?: boolean;
    enabled?: boolean;
  }>
): boolean {
  return items.some(
    (item) =>
      isAiProposalModule(item) &&
      item.selected !== false &&
      item.enabled !== false
  );
}

const AI_EXPLICIT_REJECT_RE =
  /\b(?:no\s+quiero|no\s+queremos|no\s+necesito|no\s+necesitamos|sin|quita(?:r)?|elimina(?:r)?|desactiva(?:r)?|nada\s+de|no\s+incluyas?)\s+(?:el\s+|la\s+|ning[uú]n\s+|ninguna\s+)?(?:m[oó]dulo\s+de\s+)?(?:ia|ai|inteligencia\s+artificial|asistente(?:\s+inteligente|\s+con\s+ia)?|chatbot|automatizaci[oó]n\s+con\s+ia)\b/i;

const AI_POSITIVE_MENTION_RE =
  /\b(ia|ai|inteligencia\s+artificial|asistente\s+inteligente|asistente\s+con\s+ia|asistente\s+virtual|chatbot|automatizaci[oó]n\s+con\s+ia)\b/i;

const AI_ASSISTANT_QUESTION_RE =
  /\b(asistente\s+con\s+ia|automatizaci[oó]n\s+o\s+un\s+asistente|sumar\s+automatizaci[oó]n|asistente\s+inteligente)\b/i;

const AFFIRMATIVE_REPLY_RE =
  /\b(s[ií]|claro|dale|ok|okey|de\s+acuerdo|agrega|agr[eé]galo|incluye|incl[uú]yelo|suma|s[uú]malo|me\s+gustar[ií]a|me\s+interesa|ponle|pongamos|por\s+favor|adelante)\b/i;

/**
 * Determina de forma determinista si el cliente pidió o aceptó expresamente IA.
 * Evita que el modelo agregue el módulo de IA (+500 Bs.) cuando el usuario no lo pidió.
 */
export function didClientRequestOrAcceptAi(params: {
  userMessage: string;
  lastAssistantMessage?: string | null;
  memoryFacts?: string[];
  previouslyHadAi?: boolean;
}): boolean {
  const {
    userMessage,
    lastAssistantMessage = null,
    memoryFacts = [],
    previouslyHadAi = false,
  } = params;

  const msg = userMessage.trim();
  if (AI_EXPLICIT_REJECT_RE.test(msg)) {
    return false;
  }

  if (previouslyHadAi) {
    return true;
  }

  const factHasAi = memoryFacts.some(
    (f) =>
      /\b(quiere\s+ia\s*:\s*s[ií]|con\s+ia|incluye\s+ia|asistente\s+ia)\b/i.test(
        f
      ) && !/\b(no|sin)\b/i.test(f)
  );
  if (factHasAi) {
    return true;
  }

  if (AI_POSITIVE_MENTION_RE.test(msg)) {
    return true;
  }

  if (
    lastAssistantMessage &&
    AI_ASSISTANT_QUESTION_RE.test(lastAssistantMessage) &&
    AFFIRMATIVE_REPLY_RE.test(msg) &&
    !/^\s*no\b/i.test(msg)
  ) {
    return true;
  }

  return false;
}

export function getAiConsumptionPlans(
  includeAi: boolean
): AiConsumptionPlanItem[] {
  return includeAi ? AI_CONSUMPTION_PLANS : [];
}

export function mapTemplateCategoryToProposalCategory(
  category: ProposalTemplateCategory
): QuoterProposal["category"] {
  if (category === "web") return "Web editorial";
  if (category === "idea") return "Idea creativa / personal";
  return "Sistema de negocio";
}

export function mapProposalCategoryToTemplateCategory(
  category: QuoterProposal["category"] | string | null | undefined
): ProposalTemplateCategory {
  const s = String(category ?? "")
    .trim()
    .toLowerCase();
  if (s === "web" || s.includes("web") || s.includes("editorial")) {
    return "web";
  }
  if (s === "idea" || s.includes("creativ") || s.includes("personal")) {
    return "idea";
  }
  return "sistema";
}

export function getHostingOptionsForCategory(
  category: ProposalTemplateCategory,
  modules: Array<{
    name?: string;
    title?: string;
    purpose?: string;
    selected?: boolean;
    enabled?: boolean;
  }> = []
): QuoterProposal["hostingOptions"] {
  if (category === "web") {
    const hasInteractiveOrPanel = modules.some(
      (m) =>
        m.selected !== false &&
        m.enabled !== false &&
        /\b(panel|autoadministrable|admin|reserva|inventario|usuario|login)\b/i.test(
          `${m.name ?? ""} ${m.title ?? ""} ${m.purpose ?? ""}`
        )
    );

    if (hasInteractiveOrPanel) {
      return [
        {
          label: "Hospedaje Web con panel o flujos",
          detail:
            "Para web autoadministrable o con flujo de reservas y respaldos automáticos.",
          monthlyText: "40 Bs./mes (o 400 Bs./año)",
        },
        {
          label: "Hospedaje Web / Landing simple",
          detail:
            "Opción económica si optas por la web informativa sin panel editable.",
          monthlyText: "10 Bs./mes (o 100 Bs./año)",
        },
        {
          label: "Servidor propio del cliente",
          detail:
            "Instalación en tu propio hosting o servidor; tú gestionas el hardware.",
          monthlyText: "0 Bs./mes (0 Bs./año)",
        },
      ];
    }

    return [
      {
        label: "Hospedaje Web / Landing MoopCode",
        detail: "Página en línea, certificado SSL y monitoreo básico.",
        monthlyText: "10 Bs./mes (o 100 Bs./año)",
      },
      {
        label: "Hospedaje Web con panel o flujos",
        detail:
          "Si luego sumas panel autoadministrable o reservas con respaldo automático.",
        monthlyText: "40 Bs./mes (o 400 Bs./año)",
      },
      {
        label: "Servidor propio del cliente",
        detail:
          "Instalación en tu propio hosting o servidor; tú gestionas el hardware.",
        monthlyText: "0 Bs./mes (0 Bs./año)",
      },
    ];
  }

  return [
    {
      label: "Servidor gestionado MoopCode (Estándar)",
      detail: "Sistema en línea, certificado SSL y copias de respaldo semanales.",
      monthlyText: "50 Bs./mes (o 500 Bs./año)",
    },
    {
      label: "Servidor gestionado MoopCode (Prioritario)",
      detail:
        "Mayor capacidad, monitoreo continuo y respaldos diarios automáticos.",
      monthlyText: "75 Bs./mes (o 750 Bs./año)",
    },
    {
      label: "Servidor propio del cliente",
      detail:
        "Instalación en tu propio equipo o servidor; tú gestionas el hardware.",
      monthlyText: "0 Bs./mes (0 Bs./año)",
    },
  ];
}

export function getDefaultInclusions(
  category: ProposalTemplateCategory
): string[] {
  if (category === "web") {
    return [
      "Diseño adaptable para computadora, tablet y celular.",
      "Publicación en línea con certificado de seguridad SSL.",
      "Metadatos básicos para compartir el enlace en WhatsApp y redes.",
      "Hasta 2 rondas de ajustes y garantía de 3 meses ante errores de código.",
    ];
  }

  return [
    "Configuración inicial y publicación del sistema listo para usar.",
    "Adaptación completa para computadora, tablet y celular.",
    "Capacitación inicial directa para ti y tu equipo.",
    "Garantía de 3 meses sin costo ante errores en lo entregado.",
  ];
}

export function getDefaultExclusions(
  category: ProposalTemplateCategory
): string[] {
  if (category === "web") {
    return [
      "Registro anual de dominio propio (.com / .bo) pagado aparte al proveedor.",
      "Correo corporativo (se coordina aparte).",
      "Sesión fotográfica profesional, redacción de textos o carga continua de contenido.",
      "Pasarelas de pago automáticas con tarjeta (si el cliente cobra por QR o WhatsApp).",
    ];
  }

  return [
    "Compra de computadoras, celulares o impresoras térmicas.",
    "Registro anual de dominio propio (.com / .bo) pagado aparte al proveedor.",
    "Carga manual de planillas o historiales antiguos.",
    "Nuevas pantallas o módulos fuera del alcance acordado.",
  ];
}

const LEVEL_4_MODULE_RE =
  /\b(facturaci[oó]n\s+electr[oó]nica|impuestos\s+nacionales|\bsiat\b|api\s+bancaria|pasarela\s+de\s+pagos?|verificaci[oó]n\s+autom[aá]tica\s+de\s+pagos?|qr\s+autom[aá]tico|cobro\s+en\s+tiempo\s+real|booking|airbnb|\berps?\b|biom[eé]trico|rayos\s*x)\b/i;

// Coincidencia sensible a mayúsculas para la sigla oficial "SIN" (Servicio de Impuestos Nacionales).
const LEVEL_4_SIN_ACRONYM_RE = /\bSIN\b/;

const MULTI_BRANCH_SCOPE_RE =
  /\b(multi[-\s]?almac[eé]n|traspasos?\s+entre\s+(?:almacenes|sucursales)|multi[-\s]?sede|multi[-\s]?sucursal|m[uú]ltiples?\s+(?:sucursales|sedes|almacenes))\b/i;

function stripNegatedClauses(text: string): string {
  return text
    .replace(
      /\b(?:sin|no\s+incluye|no\s+requiere|no\s+usa)\s+(?:api(?:\s+bancaria)?|pasarela(?:\s+de\s+pagos?)?|facturaci[oó]n(?:\s+electr[oó]nica)?|impuestos\s+nacionales|SIN|booking|airbnb|erp|biom[eé]trico|rayos\s*x|multi[-\s]?sucursal|multi[-\s]?almac[eé]n)\b/gi,
      " "
    )
    .replace(/\s{2,}/g, " ");
}

export function detectSystemComplexityTier(params: {
  category: ProposalTemplateCategory;
  modules: Array<{
    id?: string;
    name?: string;
    title?: string;
    purpose?: string;
    priority: "Indispensable" | "Opcional";
    priceBs: number;
  }>;
}): ComplexityDurationTier {
  const { category, modules } = params;
  if (category === "web") return "web";

  const level4Hit = modules.some((m) => {
    if (!isAiProposalModule(m) && Number(m.priceBs || 0) >= 700) {
      return true;
    }
    const positiveText = stripNegatedClauses(
      `${m.name ?? ""} ${m.title ?? ""} ${m.purpose ?? ""}`
    );
    return (
      LEVEL_4_MODULE_RE.test(positiveText) ||
      LEVEL_4_SIN_ACRONYM_RE.test(positiveText)
    );
  });
  if (level4Hit) return "advanced";

  const completeTotal = modules.reduce(
    (acc, m) => acc + Number(m.priceBs || 0),
    0
  );

  const hasMultiBranch = modules.some((m) => {
    const positiveText = stripNegatedClauses(
      `${m.name ?? ""} ${m.title ?? ""} ${m.purpose ?? ""}`
    );
    return MULTI_BRANCH_SCOPE_RE.test(positiveText);
  });

  // Sistema amplio: sin Nivel 4 y (6+ módulos o total Completa > 2.500 Bs. o multi-sucursal)
  if (modules.length >= 6 || completeTotal > 2500 || hasMultiBranch) {
    return "relational";
  }

  // Sistema simple / PyME: sin Nivel 4 y total Completa <= 2.500 Bs. -> 10 a 15 días hábiles
  return "standard";
}

export function getDefaultPhases(
  category: ProposalTemplateCategory,
  tierOrWide: ComplexityDurationTier | boolean = false
): QuoterProposal["phases"] {
  const tier: ComplexityDurationTier =
    typeof tierOrWide === "boolean"
      ? category === "web"
        ? "web"
        : tierOrWide
        ? "relational"
        : "standard"
      : tierOrWide;

  if (tier === "web") {
    return [
      {
        name: "Fase 1 · Diseño y estructura",
        detail: "Diseño adaptable en PC y celular con las secciones acordadas.",
        duration: "2–3 días hábiles",
      },
      {
        name: "Fase 2 · Construcción y enlaces",
        detail: "Contenido, mapa, botón a WhatsApp y extras seleccionados.",
        duration: "2–3 días hábiles",
      },
      {
        name: "Fase 3 · Ajustes y publicación",
        detail: "Hasta 2 rondas de revisión y puesta en línea definitiva.",
        duration: "1–2 días hábiles",
      },
    ];
  }

  if (tier === "advanced") {
    return [
      {
        name: "Fase 1 · Arquitectura, seguridad e integraciones",
        detail:
          "Diseño de datos, accesos por rol, entornos de prueba y contratos de API externas.",
        duration: "6–10 días hábiles",
      },
      {
        name: "Fase 2 · Desarrollo modular e integraciones críticas",
        detail:
          "Construcción separada de los flujos operativos y sincronizaciones/servicios externos.",
        duration: "14–22 días hábiles",
      },
      {
        name: "Fase 3 · Validación integral, capacitación y entrega",
        detail:
          "Pruebas de extremo a extremo, certificación funcional, capacitación y publicación.",
        duration: "5–8 días hábiles",
      },
    ];
  }

  if (tier === "relational") {
    // Suma exacta: 4+8+4 = 16 a 6+12+6 = 24 días hábiles
    return [
      {
        name: "Fase 1 · Arquitectura, roles y base",
        detail:
          "Modelo de datos relacional, accesos por perfil y estructura visual principal.",
        duration: "4–6 días hábiles",
      },
      {
        name: "Fase 2 · Módulos operativos y control",
        detail:
          "Implementación separada de los flujos clave, reglas de negocio y validaciones.",
        duration: "8–12 días hábiles",
      },
      {
        name: "Fase 3 · Pruebas, capacitación y entrega",
        detail:
          "Pruebas integrales con datos reales, capacitación por perfil y puesta en línea.",
        duration: "4–6 días hábiles",
      },
    ];
  }

  // Sistema simple / PyME: suma exacta 3+5+2 = 10 a 4+8+3 = 15 días hábiles
  return [
    {
      name: "Fase 1 · Base y diseño",
      detail: "Estructura inicial, pantallas principales y validación visual.",
      duration: "3–4 días hábiles",
    },
    {
      name: "Fase 2 · Construcción principal",
      detail: "Implementación de los módulos acordados y reglas de negocio.",
      duration: "5–8 días hábiles",
    },
    {
      name: "Fase 3 · Pruebas y publicación",
      detail: "Pruebas con datos reales, capacitación y salida en vivo.",
      duration: "2–3 días hábiles",
    },
  ];
}

/**
 * Alinea las duraciones (y limpia textos impropios de API externas en sistemas simples)
 * de un arreglo de fases personalizado con la escala proporcional real del proyecto.
 */
export function alignPhasesWithComplexity<
  T extends { name: string; duration: string; deliverable?: string; detail?: string }
>(
  phases: T[],
  category: ProposalTemplateCategory,
  modules: Array<{
    id?: string;
    name?: string;
    title?: string;
    purpose?: string;
    priority: "Indispensable" | "Opcional";
    priceBs: number;
  }>
): T[] {
  const tier = detectSystemComplexityTier({ category, modules });
  const reference = getDefaultPhases(category, tier);
  if (phases.length === 0) return phases;

  return phases.slice(0, 3).map((ph, idx) => {
    const ref = reference[idx] ?? reference[reference.length - 1];
    const next = { ...ph, duration: ref.duration };

    // Nunca dejar textos de "contratos de API externas / certificación funcional" en sistemas sin Nivel 4
    if (tier !== "advanced") {
      if (
        typeof next.deliverable === "string" &&
        /\b(contratos?\s+de\s+api\s+externas?|certificaci[oó]n\s+funcional)\b/i.test(
          next.deliverable
        )
      ) {
        next.deliverable = ref.detail;
      }
      if (
        typeof next.detail === "string" &&
        /\b(contratos?\s+de\s+api\s+externas?|certificaci[oó]n\s+funcional)\b/i.test(
          next.detail
        )
      ) {
        next.detail = ref.detail;
      }
    }

    return next;
  });
}

export function computeEstimatedDaysFromPhases(
  phases: Array<{ duration: string }>
): string {
  let totalMin = 0;
  let totalMax = 0;
  let matchedAny = false;

  for (const phase of phases) {
    const raw = phase.duration ?? "";
    const rangeMatch = raw.match(/(\d+)\s*(?:–|-|—|a|al)\s*(\d+)/i);
    if (rangeMatch) {
      const a = Number(rangeMatch[1]);
      const b = Number(rangeMatch[2]);
      if (Number.isFinite(a) && Number.isFinite(b)) {
        totalMin += Math.min(a, b);
        totalMax += Math.max(a, b);
        matchedAny = true;
        continue;
      }
    }
    const singleMatch = raw.match(/(\d+)/);
    if (singleMatch) {
      const d = Number(singleMatch[1]);
      if (Number.isFinite(d)) {
        totalMin += d;
        totalMax += d;
        matchedAny = true;
      }
    }
  }

  if (!matchedAny || totalMax <= 0) {
    return "10 a 15 días hábiles";
  }

  return totalMin === totalMax
    ? `${totalMin} días hábiles`
    : `${totalMin} a ${totalMax} días hábiles`;
}

export function getDefaultEstimatedDays(
  category: ProposalTemplateCategory,
  wideSystem = false
): string {
  return computeEstimatedDaysFromPhases(getDefaultPhases(category, wideSystem));
}

export function userExplicitlyRequestsAllOptionals(message: string): boolean {
  return /\b(todos?\s+los\s+opcionales|todos?\s+los\s+m[oó]dulos|paquete\s+completo|opci[oó]n\s+completa|activa(?:r)?\s+todos?|incluye(?:r)?\s+todos?|con\s+todo)\b/i.test(
    message
  );
}

export function userExplicitlyRequestsBasicOnly(message: string): boolean {
  return /\b(solo\s+(?:la\s+|opci[oó]n\s+|versi[oó]n\s+)?b[aá]sica|solo\s+(?:los\s+)?indispensables|sin\s+(?:m[oó]dulos\s+)?opcionales|desactiva(?:r)?\s+todos?\s+los\s+opcionales)\b/i.test(
    message
  );
}

/**
 * Garantiza por defecto el escalonamiento Básica < Recomendada < Completa:
 * - Si hay >= 1 opcionales y TODOS están desactivados, activa el de mayor impacto.
 * - Si hay >= 2 opcionales y TODOS están activos, desactiva 1 opcional secundario (no-IA).
 */
export function ensureDistinctOptionalSelection<
  T extends {
    id?: string;
    name?: string;
    title?: string;
    priority: "Indispensable" | "Opcional";
    priceBs: number;
  }
>(
  items: T[],
  flagKey: "selected" | "enabled",
  options?: { allowAllOff?: boolean; allowAllOn?: boolean }
): T[] {
  const optionalIndices: number[] = [];
  items.forEach((item, idx) => {
    if (item.priority === "Opcional") {
      optionalIndices.push(idx);
    }
  });

  if (optionalIndices.length === 0) {
    return items;
  }

  const activeCount = optionalIndices.filter((idx) =>
    Boolean((items[idx] as Record<string, unknown>)[flagKey])
  ).length;

  // Caso 1: Todos apagados -> activar 1 de mayor impacto para que Recomendada > Básica
  if (activeCount === 0 && !options?.allowAllOff) {
    let bestIdx = optionalIndices[0];
    let highestPrice = -1;
    for (const idx of optionalIndices) {
      const price = Number(items[idx].priceBs || 0);
      if (price > highestPrice) {
        highestPrice = price;
        bestIdx = idx;
      }
    }
    return items.map((item, idx) =>
      idx === bestIdx ? ({ ...item, [flagKey]: true } as T) : item
    );
  }

  // Caso 2: 2+ opcionales y todos encendidos -> apagar 1 secundario para que Recomendada < Completa
  if (
    optionalIndices.length >= 2 &&
    activeCount === optionalIndices.length &&
    !options?.allowAllOn
  ) {
    let targetIdx = optionalIndices[optionalIndices.length - 1];
    let bestScore = Number.POSITIVE_INFINITY;

    for (const idx of optionalIndices) {
      const item = items[idx];
      const aiPenalty = isAiProposalModule(item) ? 100_000 : 0;
      const score = aiPenalty + Number(item.priceBs || 0);
      if (score <= bestScore) {
        bestScore = score;
        targetIdx = idx;
      }
    }

    return items.map((item, idx) =>
      idx === targetIdx ? ({ ...item, [flagKey]: false } as T) : item
    );
  }

  return items;
}

export function formatExclusionLabel(raw: string): string {
  const cleaned = cleanPlainPrice(raw)
    .replace(
      /^(?:no\s+quiero|no\s+queremos|no\s+necesito|no\s+necesitamos|no\s+incluye|no|sin)\s+/i,
      ""
    )
    .replace(/^[.,;:\-–—\s]+/, "")
    .trim();
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function normalizeExclusionKey(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(
      /^(?:no quiero|no queremos|no necesito|no necesitamos|sin|no incluye|no requiere|no necesita|no)\s+/i,
      ""
    )
    .replace(
      /\b(?:la|el|los|las|de|del|al|con|para|por|en|un|una|unos|unas)\b/g,
      " "
    )
    .replace(/\s{2,}/g, " ")
    .trim();
}

const EXCLUSION_CONCEPT_PATTERNS: Array<{ concept: string; re: RegExp }> = [
  {
    concept: "concept:pagos-tarjeta",
    re: /\b(pasarelas?\s+pago|pagos?\s+(?:automaticos?\s+)?tarjeta|cobros?\s+tarjeta|tarjetas?\s+(?:credito|debito)|tarjeta)\b/,
  },
  {
    concept: "concept:facturacion-electronica",
    re: /\b(facturacion\s+electronica|factura\s+electronica|impuestos\s+nacionales|facturacion\s+linea|facturacion)\b/,
  },
  {
    concept: "concept:dominio-propio",
    re: /\b(dominio\s+propio|registro\s+(?:anual\s+)?dominio|com\s+bo)\b/,
  },
  {
    concept: "concept:correo-corporativo",
    re: /\b(correo\s+corporativo|correos?\s+corporativos?|cuentas?\s+correo)\b/,
  },
  {
    concept: "concept:fotos-contenido",
    re: /\b(sesion\s+fotografica|redaccion\s+textos|carga\s+continua\s+contenido)\b/,
  },
  {
    concept: "concept:carga-historiales",
    re: /\b(carga\s+manual\s+(?:planillas|historiales)|historiales?\s+antiguos?)\b/,
  },
];

export function getExclusionCanonicalKey(text: string): string {
  const norm = normalizeExclusionKey(text);
  if (!norm) return "";
  for (const entry of EXCLUSION_CONCEPT_PATTERNS) {
    if (entry.re.test(norm)) {
      return entry.concept;
    }
  }
  return norm;
}

export function mergeUniqueExclusions(
  customList: string[],
  defaultList: string[],
  maxItems = 8
): string[] {
  const seenKeys = new Set<string>();
  const keptNormalized: string[] = [];
  const result: string[] = [];

  for (const raw of [...customList, ...defaultList]) {
    const clean = formatExclusionLabel(raw);
    if (!clean) continue;
    const norm = normalizeExclusionKey(clean);
    const canonical = getExclusionCanonicalKey(clean);
    if (!norm || !canonical) continue;

    if (seenKeys.has(canonical) || seenKeys.has(norm)) continue;

    const isSubstringDup =
      norm.length >= 8 &&
      keptNormalized.some(
        (existing) =>
          existing.length >= 8 &&
          (existing.includes(norm) || norm.includes(existing))
      );
    if (isSubstringDup) continue;

    seenKeys.add(canonical);
    seenKeys.add(norm);
    keptNormalized.push(norm);
    result.push(clean);
    if (result.length >= maxItems) break;
  }

  return result;
}

export function assembleProposalFromTemplate(params: {
  category: ProposalTemplateCategory;
  projectTitle: string;
  summary: string;
  estimatedDays?: string;
  modules: QuoterModule[];
  facts?: string[];
  customExclusions?: string[];
  memoryExclusions?: string[];
}): QuoterProposal {
  const {
    category,
    projectTitle,
    summary,
    modules,
    customExclusions = [],
    memoryExclusions = [],
  } = params;

  const tier = detectSystemComplexityTier({ category, modules });
  const phases = getDefaultPhases(category, tier);
  const computedEstimatedDays = computeEstimatedDaysFromPhases(phases);
  const prioritizedCustom = [...customExclusions, ...memoryExclusions];

  return {
    projectTitle: projectTitle.trim() || "Proyecto Digital a Medida",
    category: mapTemplateCategoryToProposalCategory(category),
    summary:
      summary.trim() ||
      "Solución diseñada a medida para resolver el flujo principal descrito con pago único por desarrollo.",
    estimatedDays: computedEstimatedDays,
    modules,
    phases,
    inclusions: getDefaultInclusions(category),
    exclusions: mergeUniqueExclusions(
      prioritizedCustom,
      getDefaultExclusions(category)
    ),
    hostingOptions: getHostingOptionsForCategory(category, modules).map(
      (opt) => ({
        ...opt,
        monthlyText: cleanPlainPrice(opt.monthlyText),
      })
    ),
  };
}
