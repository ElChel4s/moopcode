"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  type ProposalRecord,
  type QuoterWorkspaceData,
} from "./_types";
import {
  requireQuoterAdmin,
  verifyQuoterUserIdentity,
} from "./_lib/auth";
import {
  fetchQuotesHistoryRows,
  isMissingMigrationColumnError,
  loadCatalogAndClientsContext,
} from "./_lib/context-loader";
import {
  buildFallbackHeliumPrompt,
  buildFallbackSql,
  buildQuotesHistoryDbPayload,
  DEFAULT_STARTER_BLOCKS,
  DEFAULT_STARTER_PHASES,
  formatBoliviaDateLabel,
  formatBoliviaTime,
  mapDbRowToProposal,
} from "./_lib/proposal-helpers";

const createQuoteSchema = z
  .object({
    clientName: z.string().trim().min(1).max(120).optional(),
    sector: z.string().trim().min(1).max(120).optional(),
    city: z.string().trim().min(1).max(80).optional(),
    projectTitle: z.string().trim().min(1).max(180).optional(),
  })
  .optional();

const proposalBlockSchema = z.object({
  id: z.string().trim().min(1).max(80),
  enabled: z.boolean(),
  priority: z.enum(["Indispensable", "Opcional"]),
  title: z.string().trim().min(1).max(140),
  purpose: z.string().trim().min(1).max(600),
  priceBs: z.number().min(0).max(1_000_000),
  catalogSlug: z.string().trim().max(80).nullable().optional(),
});

const phaseItemSchema = z.object({
  id: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(140),
  deliverable: z.string().trim().min(1).max(400),
  duration: z.string().trim().min(1).max(80),
});

const audioSummarySchema = z.object({
  fileName: z.string().trim().max(180),
  detectedClient: z.string().trim().max(120),
  detectedSector: z.string().trim().max(120),
  needs: z.array(z.string().trim().max(260)).max(25),
  painPoints: z.array(z.string().trim().max(260)).max(25),
  openQuestions: z.array(z.string().trim().max(260)).max(25),
  transcriptExcerpt: z.string().trim().max(6000),
});

const chatActionSchema = z.object({
  id: z.string().trim().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  actionType: z.enum([
    "add_roles",
    "set_hosting_50",
    "set_hosting_75",
    "set_basic_only",
    "plain_language",
    "add_phases",
    "add_ai",
    "send_prompt",
  ]),
  messageText: z.string().trim().max(500).optional(),
});

const chatMessageSchema = z.object({
  id: z.string().trim().min(1).max(100),
  sender: z.enum(["operator", "copilot"]),
  time: z.string().trim().min(1).max(20),
  text: z.string().trim().min(1).max(12000),
  memoryNote: z.string().trim().max(500).optional(),
  actions: z.array(chatActionSchema).max(10).optional(),
  audioSummary: audioSummarySchema.optional(),
});

const hostingItemSchema = z.object({
  label: z.string().trim().min(1).max(120),
  detail: z.string().trim().max(260),
  monthlyText: z.string().trim().min(1).max(80),
});

const saveProposalSchema = z.object({
  id: z.string().uuid("Identificador de propuesta inválido."),
  code: z.string().trim().min(1).max(40),
  date: z.string().trim().min(1).max(40),
  validity: z.string().trim().min(1).max(40),
  clientName: z.string().trim().min(1).max(120),
  contactName: z.string().trim().min(1).max(120),
  sector: z.string().trim().min(1).max(120),
  city: z.string().trim().min(1).max(80),
  whatsappNumber: z.string().trim().min(1).max(40),
  projectTitle: z.string().trim().min(1).max(200),
  executiveSummary: z.string().trim().min(1).max(3000),
  hostingId: z.enum(["web-10", "web-40", "vps-50", "vps-75", "own-0"]),
  hostingOptions: z.array(hostingItemSchema).max(5).optional(),
  aiEnabled: z.boolean(),
  aiPlanId: z.enum(["ai-30", "ai-50", "ai-100", "ai-own"]),
  blocks: z.array(proposalBlockSchema).max(50),
  phases: z.array(phaseItemSchema).max(20),
  inclusions: z.array(z.string().trim().max(300)).max(20).optional(),
  exclusions: z.array(z.string().trim().max(300)).max(20).optional(),
  inclusionsExtra: z.array(z.string().trim().max(300)).max(20).optional(),
  exclusionsExtra: z.array(z.string().trim().max(300)).max(20).optional(),
  masterPromptForHelium: z.string().max(30000),
  generatedSql: z.string().max(25000),
  status: z.enum(["DRAFT", "SENT", "APPROVED", "REJECTED"]),
  rawMeetingNotes: z.string().max(20000),
  targetBudgetBs: z.number().min(0).max(10_000_000).nullable(),
  messages: z.array(chatMessageSchema).max(200),
});

export type ActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

export async function getQuoterWorkspaceDataAction(): Promise<
  ActionResult<QuoterWorkspaceData>
> {
  try {
    const { supabase } = await verifyQuoterUserIdentity();

    const [isAdminRes, quotesRes, contextRes] = await Promise.all([
      supabase.rpc("is_factory_admin"),
      fetchQuotesHistoryRows(supabase),
      loadCatalogAndClientsContext(supabase),
    ]);

    if (isAdminRes.error || isAdminRes.data !== true) {
      return {
        success: false,
        error:
          "Permisos insuficientes: se requiere validación is_factory_admin().",
      };
    }

    if (quotesRes.errorMessage) {
      return { success: false, error: quotesRes.errorMessage };
    }
    if (contextRes.contextError) {
      return { success: false, error: contextRes.contextError };
    }

    const proposals = quotesRes.rows.map(mapDbRowToProposal);

    return {
      success: true,
      data: {
        proposals,
        catalogModules: contextRes.catalogModules,
        knownClients: contextRes.knownClients,
        todayLabel: formatBoliviaDateLabel(),
        chatModelName:
          process.env.GEMINI_MODEL_CHAT?.trim() || "gemini-3.5-flash-lite",
        audioModelName:
          process.env.GEMINI_MODEL_AUDIO?.trim() || "gemini-3.1-flash-lite",
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
        pendingMigrationNotice: quotesRes.pendingMigrationNotice,
      },
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo cargar el espacio de trabajo de Cotizador IA.",
    };
  }
}

export async function createQuoteConversationAction(
  input?: z.input<typeof createQuoteSchema>
): Promise<ActionResult<ProposalRecord>> {
  try {
    const parsed = createQuoteSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error:
          parsed.error.issues[0]?.message ?? "Datos iniciales inválidos.",
      };
    }

    const { supabase } = await requireQuoterAdmin();

    const { count } = await supabase
      .from("quotes_history")
      .select("id", { count: "exact", head: true });

    const seq = Number(count ?? 0) + 1;
    const now = new Date();
    const code = `PROP-${now.getFullYear()}-${String(seq).padStart(3, "0")}`;
    const clientName = parsed.data?.clientName || "Nuevo Prospecto";
    const sector = parsed.data?.sector || "Comercial";
    const city = parsed.data?.city || "";
    const projectTitle =
      parsed.data?.projectTitle || "Nuevo Sistema Web a Medida";

    const draftProposal: ProposalRecord = {
      id: "pending",
      code,
      date: formatBoliviaDateLabel(now),
      validity: "15 días",
      clientName,
      contactName: "Por definir",
      sector,
      city,
      whatsappNumber: "+591 75857759",
      projectTitle,
      executiveSummary:
        "Propuesta técnica y económica para el desarrollo e implementación de una solución web a medida orientada a ordenar y agilizar la operación diaria del negocio.",
      hostingId: "vps-50",
      aiEnabled: false,
      aiPlanId: "ai-30",
      blocks: DEFAULT_STARTER_BLOCKS,
      phases: DEFAULT_STARTER_PHASES,
      inclusionsExtra: [],
      exclusionsExtra: [],
      masterPromptForHelium: "",
      generatedSql: "",
      status: "DRAFT",
      rawMeetingNotes: `Nueva conversación ${code} creada desde Cotizador IA.`,
      targetBudgetBs: null,
      messages: [
        {
          id: `c-${now.getTime()}`,
          sender: "copilot",
          time: formatBoliviaTime(now),
          text: "Nueva charla iniciada. Cuéntame qué negocio es, en qué ciudad está, qué necesita resolver o adjunta un audio de WhatsApp del cliente para armar la propuesta.",
        },
      ],
    };

    draftProposal.generatedSql = buildFallbackSql(draftProposal);
    draftProposal.masterPromptForHelium =
      buildFallbackHeliumPrompt(draftProposal);

    const payload = buildQuotesHistoryDbPayload(draftProposal);

    const insertRes = await supabase
      .from("quotes_history")
      .insert(payload)
      .select(
        "id, quote_code, prospect_name, rubro, raw_meeting_notes, target_budget_bs, recommended_modules, total_quoted_bs, generated_proposal_md, generated_sql_adapted, generated_ide_prompt, status, messages_json, proposal_state_json, created_at, updated_at"
      )
      .single();

    if (insertRes.error) {
      if (isMissingMigrationColumnError(insertRes.error)) {
        return {
          success: false,
          error:
            "Ejecuta primero la migración 202612250001_quoter_chat_state.sql en Supabase para crear charlas persistentes.",
        };
      }
      return {
        success: false,
        error: `No se pudo crear la conversación: ${insertRes.error.message}`,
      };
    }

    revalidatePath("/quoter");
    return {
      success: true,
      data: mapDbRowToProposal(insertRes.data),
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo crear la conversación.",
    };
  }
}

export async function saveQuoteProposalAction(
  input: ProposalRecord
): Promise<ActionResult<ProposalRecord>> {
  try {
    const parsed = saveProposalSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error:
          parsed.error.issues[0]?.message ??
          "Los datos de la propuesta no pasaron la validación.",
      };
    }

    const { supabase } = await requireQuoterAdmin();
    const validatedProposal: ProposalRecord = parsed.data;
    const payload = buildQuotesHistoryDbPayload(validatedProposal);

    const updateRes = await supabase
      .from("quotes_history")
      .update(payload)
      .eq("id", validatedProposal.id)
      .select("id")
      .maybeSingle();

    if (updateRes.error) {
      if (isMissingMigrationColumnError(updateRes.error)) {
        return {
          success: false,
          error:
            "Ejecuta primero la migración 202612250001_quoter_chat_state.sql en Supabase para guardar cambios en la nube.",
        };
      }
      return {
        success: false,
        error: `No se pudo guardar en quotes_history: ${updateRes.error.message}`,
      };
    }

    revalidatePath("/quoter");
    return { success: true, data: validatedProposal };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Error inesperado guardando la propuesta.",
    };
  }
}

export async function getUnreadPublicQuotesCountAction(): Promise<number> {
  try {
    const { supabase } = await requireQuoterAdmin();
    const res = await supabase
      .from("public_quotes")
      .select("id", { count: "exact", head: true })
      .eq("status", "NUEVA");
    if (res.error) return 0;
    return Number(res.count ?? 0);
  } catch {
    return 0;
  }
}

export async function deleteQuoteConversationAction(
  quoteId: string
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const parsed = z.string().uuid("ID de conversación inválido.").safeParse(quoteId);
    if (!parsed.success) {
      return { success: false, error: parsed.error.issues[0]?.message ?? "ID inválido." };
    }

    const { supabase } = await requireQuoterAdmin();
    const delRes = await supabase
      .from("quotes_history")
      .delete()
      .eq("id", parsed.data);

    if (delRes.error) {
      return {
        success: false,
        error: `No se pudo eliminar la conversación: ${delRes.error.message}`,
      };
    }

    revalidatePath("/quoter");
    return { success: true, data: { deletedId: parsed.data } };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Error eliminando conversación.",
    };
  }
}
