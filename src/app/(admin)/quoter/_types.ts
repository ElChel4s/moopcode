export type ModulePriority = "Indispensable" | "Opcional";
export type AiPlanId = "ai-30" | "ai-50" | "ai-100" | "ai-own";
export type QuoteStatus = "DRAFT" | "SENT" | "APPROVED" | "REJECTED";

export interface ProposalBlock {
  id: string;
  enabled: boolean;
  priority: ModulePriority;
  title: string;
  purpose: string;
  priceBs: number;
  catalogSlug?: string | null;
}

export interface PhaseItem {
  id: string;
  name: string;
  deliverable: string;
  duration: string;
}

export interface HostingOption {
  id: string;
  label: string;
  short: string;
  feeBs: number;
  annualFeeBs: number;
  note: string;
}

export interface ProposalHostingItem {
  label: string;
  detail: string;
  monthlyText: string;
}

export interface AiPlanOption {
  id: AiPlanId;
  label: string;
  short: string;
  feeBs: number;
  note: string;
}

export type ChatActionType =
  | "add_roles"
  | "set_hosting_50"
  | "set_hosting_75"
  | "set_basic_only"
  | "plain_language"
  | "add_phases"
  | "add_ai"
  | "send_prompt";

export interface ChatAction {
  id: string;
  label: string;
  actionType: ChatActionType;
  messageText?: string;
}

export interface AudioTranscriptionSummary {
  fileName: string;
  detectedClient: string;
  detectedSector: string;
  needs: string[];
  painPoints: string[];
  openQuestions: string[];
  transcriptExcerpt: string;
}

export interface ChatMessage {
  id: string;
  sender: "operator" | "copilot";
  time: string;
  text: string;
  memoryNote?: string;
  actions?: ChatAction[];
  audioSummary?: AudioTranscriptionSummary;
}

export interface ProposalRecord {
  id: string;
  code: string;
  date: string;
  validity: string;
  clientName: string;
  contactName: string;
  sector: string;
  city: string;
  whatsappNumber: string;
  projectTitle: string;
  executiveSummary: string;
  hostingId: string;
  hostingOptions?: ProposalHostingItem[];
  aiEnabled: boolean;
  aiPlanId: AiPlanId;
  blocks: ProposalBlock[];
  phases: PhaseItem[];
  inclusions?: string[];
  exclusions?: string[];
  inclusionsExtra?: string[];
  exclusionsExtra?: string[];
  masterPromptForHelium: string;
  generatedSql: string;
  status: QuoteStatus;
  rawMeetingNotes: string;
  targetBudgetBs: number | null;
  messages: ChatMessage[];
}

export interface GeminiProposalPatch {
  clientName?: string;
  contactName?: string;
  sector?: string;
  city?: string;
  projectTitle?: string;
  executiveSummary?: string;
  hostingId?: string;
  hostingOptions?: ProposalHostingItem[];
  aiEnabled?: boolean;
  aiPlanId?: AiPlanId;
  targetBudgetBs?: number | null;
  inclusions?: string[];
  exclusions?: string[];
  inclusionsExtra?: string[];
  exclusionsExtra?: string[];
  generatedSql?: string;
  blocks?: ProposalBlock[];
  phases?: PhaseItem[];
}

export interface CatalogModuleSummary {
  id: string;
  slug: string;
  name: string;
  category: string;
  commercialDescription: string;
  technicalDescription: string;
  tiersPricing: Record<string, number>;
  dependencies: string[];
  currentVersion: string;
}

export interface KnownClientSummary {
  id: string;
  clientCode: string;
  businessName: string;
  rubro: string;
  contactName: string;
  contactWhatsapp: string;
  cityDepartment: string;
  systemType: string;
  hostingMode: string;
  monthlyHostingBs: number;
  serviceStatus: string;
}

export interface QuoterWorkspaceData {
  proposals: ProposalRecord[];
  catalogModules: CatalogModuleSummary[];
  knownClients: KnownClientSummary[];
  todayLabel: string;
  chatModelName: string;
  audioModelName: string;
  geminiConfigured: boolean;
  pendingMigrationNotice: string | null;
}

export const HOSTING_OPTIONS: HostingOption[] = [
  {
    id: "web-10",
    label: "Web / Landing — 10 Bs./mes (o 100 Bs./año)",
    short: "Web 10 Bs./mes",
    feeBs: 10,
    annualFeeBs: 100,
    note: "Página web o landing informativa sin panel editable, con SSL.",
  },
  {
    id: "web-40",
    label: "Web con panel — 40 Bs./mes (o 400 Bs./año)",
    short: "Web 40 Bs./mes",
    feeBs: 40,
    annualFeeBs: 400,
    note: "Web autoadministrable o con flujo de reservas y respaldos automáticos.",
  },
  {
    id: "vps-50",
    label: "VPS MoopCode — 50 Bs./mes (o 500 Bs./año)",
    short: "VPS 50 Bs./mes",
    feeBs: 50,
    annualFeeBs: 500,
    note: "Servidor gestionado estándar, SSL y respaldos semanales.",
  },
  {
    id: "vps-75",
    label: "VPS MoopCode — 75 Bs./mes (o 750 Bs./año)",
    short: "VPS 75 Bs./mes",
    feeBs: 75,
    annualFeeBs: 750,
    note: "Mayor capacidad, monitoreo continuo y respaldos diarios.",
  },
  {
    id: "own-0",
    label: "Servidor propio — 0 Bs./mes (0 Bs./año)",
    short: "Propio 0 Bs./mes",
    feeBs: 0,
    annualFeeBs: 0,
    note: "Despliegue en la infraestructura administrada por el cliente.",
  },
];

export const AI_PLAN_OPTIONS: AiPlanOption[] = [
  {
    id: "ai-30",
    label: "Estándar — 30 Bs./mes",
    short: "IA: 30 Bs./mes",
    feeBs: 30,
    note: "Bolsa mensual básica de consultas y resúmenes.",
  },
  {
    id: "ai-50",
    label: "Medio — 50 Bs./mes",
    short: "IA: 50 Bs./mes",
    feeBs: 50,
    note: "Bolsa ampliada para uso diario en equipo.",
  },
  {
    id: "ai-100",
    label: "Intensivo — 100 Bs./mes",
    short: "IA: 100 Bs./mes",
    feeBs: 100,
    note: "Mayor capacidad + recargas extras a pedido.",
  },
  {
    id: "ai-own",
    label: "Cuenta propia — 0 Bs./mes",
    short: "IA: Propia",
    feeBs: 0,
    note: "Conectado a la clave del cliente, paga directo al proveedor.",
  },
];

export const DEFAULT_INCLUSIONS: string[] = [
  "Configuración inicial y publicación del sistema listo para usar.",
  "Adaptación para computadora, tablet y celular.",
  "Capacitación inicial para ti y tu equipo.",
  "Garantía de 3 meses sin costo para corregir errores del sistema entregado.",
];

export const DEFAULT_EXCLUSIONS: string[] = [
  "Compra de computadoras, celulares o impresoras térmicas.",
  "Registro de dominio propio (ej. .com o .bo).",
  "Carga manual de historiales o planillas muy antiguas.",
  "Nuevas pantallas o módulos que no estén en la lista.",
];
