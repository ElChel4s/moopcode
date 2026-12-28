export interface QuoterModule {
  id: string;
  name: string;
  purpose: string;
  priority: "Indispensable" | "Opcional";
  priceBs: number;
  selected: boolean;
}

export interface QuoterProposal {
  projectTitle: string;
  category:
    | "Sistema de negocio"
    | "Web editorial"
    | "Idea creativa / personal";
  summary: string;
  estimatedDays: string;
  hostingOptions: { label: string; detail: string; monthlyText: string }[];
  phases: { name: string; detail: string; duration: string }[];
  inclusions: string[];
  exclusions: string[];
  modules: QuoterModule[];
}

export interface QuoterCompactModule {
  id: string;
  name: string;
  priority: "Indispensable" | "Opcional";
  priceBs: number;
  selected: boolean;
}

export interface QuoterCompactProposal {
  projectTitle: string;
  estimatedDays: string;
  modules: QuoterCompactModule[];
}

export type ConversationMemoryCategory = "web" | "sistema" | "idea" | null;

export interface ConversationMemory {
  client: string;
  category: ConversationMemoryCategory;
  facts: string[];
  exclusions: string[];
}

export const EMPTY_CONVERSATION_MEMORY: ConversationMemory = {
  client: "",
  category: null,
  facts: [],
  exclusions: [],
};

export interface QuoterInlineSnapshot {
  projectTitle: string;
  activeCount: number;
  recommendedBs: number;
  estimatedDays: string;
}

export interface QuoterMessage {
  id: string;
  role: "user" | "studio";
  text: string;
  time: string;
  proposalSnapshot?: QuoterInlineSnapshot;
}

export interface QuoterReply {
  text: string;
  proposal?: QuoterProposal;
  memory?: ConversationMemory;
  isOffTopic?: boolean;
  isError?: boolean;
}

export interface QuoterRequestPayload {
  sessionId: string;
  message: string;
  memory?: ConversationMemory;
  lastStudioMessage?: string | null;
  currentProposal: QuoterCompactProposal | QuoterProposal | null;
}

interface PublicQuoterApiResponse {
  success?: boolean;
  text?: string;
  proposal?: QuoterProposal;
  memory?: ConversationMemory;
  isOffTopic?: boolean;
  error?: string;
}

export function compactProposalForRequest(
  proposal: QuoterProposal | null
): QuoterCompactProposal | null {
  if (!proposal) return null;
  return {
    projectTitle: proposal.projectTitle,
    estimatedDays: proposal.estimatedDays,
    modules: proposal.modules.map((m) => ({
      id: m.id,
      name: m.name,
      priority: m.priority,
      priceBs: m.priceBs,
      selected: m.selected,
    })),
  };
}

/**
 * Cliente público desacoplado del cotizador MoopCode.
 * Se comunica únicamente con POST /api/public/quoter (sin credenciales ni acceso a Supabase).
 */
export async function sendQuoterMessage(
  payload: QuoterRequestPayload
): Promise<QuoterReply> {
  try {
    const response = await fetch("/api/public/quoter", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    let data: PublicQuoterApiResponse = {};
    try {
      data = (await response.json()) as PublicQuoterApiResponse;
    } catch {
      data = {};
    }

    if (response.status === 429) {
      return {
        text:
          data.error ||
          "Alcanzaste el límite temporal de consultas por hora en el cotizador en línea. Puedes descargar tu propuesta actual en PDF o volver a intentarlo en unos minutos.",
        isError: true,
      };
    }

    if (!response.ok || !data.text) {
      return {
        text:
          data.error ||
          "No pudimos procesar tu consulta en este momento. Intenta enviar el mensaje nuevamente en unos segundos.",
        isError: true,
      };
    }

    return {
      text: data.text,
      proposal: data.proposal,
      memory: data.memory,
      isOffTopic: Boolean(data.isOffTopic),
    };
  } catch {
    return {
      text: "Parece que hubo un corte temporal de conexión. Verifica tu internet e inténtalo de nuevo sin perder tu conversación.",
      isError: true,
    };
  }
}
