"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireQuoterAdmin } from "@/app/(admin)/quoter/_lib/auth";
import {
  buildQuotesHistoryDbPayload,
  formatBoliviaDateLabel,
  formatBoliviaTime,
} from "@/app/(admin)/quoter/_lib/proposal-helpers";
import type {
  ProposalBlock,
  ProposalRecord,
} from "@/app/(admin)/quoter/_types";
import {
  MOOPCODE_WHATSAPP_DISPLAY,
  type PublicQuoteRecord,
} from "@/lib/publicQuotesTypes";
import {
  hasSelectedAiModule,
  mapProposalCategoryToTemplateCategory,
} from "@/lib/proposalTemplates";

export type QuotesActionResult<T> =
  | { success: true; data: T }
  | { success: false; error: string };

function formatPackageName(pkg: PublicQuoteRecord["selected_package"]): string {
  if (pkg === "BASICA") return "Básica";
  if (pkg === "COMPLETA") return "Completa";
  return "Recomendada";
}

/**
 * Crea SIEMPRE una nueva sesión/chat independiente en quotes_history a partir
 * de una cotización recibida desde la web pública (sin sobrescribir chats previos)
 * y devuelve el UUID para abrirla directamente en /quoter.
 */
export async function openPublicQuoteInQuoterAction(
  publicQuoteId: string
): Promise<QuotesActionResult<{ quoteId: string; unreadCount: number }>> {
  const idCheck = z
    .string()
    .uuid("ID de cotización inválido.")
    .safeParse(publicQuoteId);
  if (!idCheck.success) {
    return {
      success: false,
      error: idCheck.error.issues[0]?.message ?? "ID inválido.",
    };
  }

  try {
    const { supabase } = await requireQuoterAdmin();

    const quoteRes = await supabase
      .from("public_quotes")
      .select(
        "id, proposal_code, status, company_name, contact_name, phone, email, notes, selected_package, total_bs, quote_data, created_at, updated_at"
      )
      .eq("id", idCheck.data)
      .maybeSingle();

    if (quoteRes.error || !quoteRes.data) {
      return {
        success: false,
        error:
          quoteRes.error?.message ??
          "No se encontró la cotización solicitada.",
      };
    }

    const row = quoteRes.data as PublicQuoteRecord;

    // Generar un código trazable nuevo si esta cotización ya se abrió antes
    const existingRes = await supabase
      .from("quotes_history")
      .select("id", { count: "exact", head: true })
      .ilike("quote_code", `${row.proposal_code}%`);

    const revisionCount = Number(existingRes.count ?? 0);
    const sessionCode =
      revisionCount > 0
        ? `${row.proposal_code}-R${revisionCount + 1}`
        : row.proposal_code;

    const data = row.quote_data;
    const now = new Date();
    const category = mapProposalCategoryToTemplateCategory(data.category);
    const hasPanelOrInteractive = data.modules.some(
      (m) =>
        m.selected &&
        /\b(panel|autoadministrable|admin|reserva|inventario|usuario|login)\b/i.test(
          `${m.name} ${m.purpose}`
        )
    );

    const blocks: ProposalBlock[] = data.modules.map((m, idx) => ({
      id: m.id || `block-${idx + 1}`,
      enabled: m.priority === "Indispensable" ? true : m.selected,
      priority: m.priority,
      title: m.name,
      purpose: m.purpose,
      priceBs: Math.round(Number(m.priceBs || 0)),
      catalogSlug: null,
    }));

    const hostingId =
      category === "web"
        ? hasPanelOrInteractive
          ? "web-40"
          : "web-10"
        : "vps-50";

    const packageLabel = formatPackageName(row.selected_package);
    const totalFormatted = Number(row.total_bs ?? 0).toLocaleString("es-BO");
    const activeCount = blocks.filter((b) => b.enabled).length;
    const optionalCount = blocks.filter((b) => b.priority === "Opcional").length;
    const aiSelected = hasSelectedAiModule(data.modules);

    const draft: ProposalRecord = {
      id: "pending",
      code: sessionCode,
      date: formatBoliviaDateLabel(new Date(row.created_at)),
      validity: "15 días",
      clientName: row.company_name,
      contactName: `${row.contact_name} (${row.phone})`,
      sector: data.category,
      city: "",
      whatsappNumber: MOOPCODE_WHATSAPP_DISPLAY,
      projectTitle: data.projectTitle,
      executiveSummary: data.summary,
      hostingId,
      hostingOptions: data.hostingOptions,
      aiEnabled: aiSelected,
      aiPlanId: "ai-30",
      blocks,
      phases: data.phases.map((ph, idx) => ({
        id: `ph-${idx + 1}`,
        name: ph.name,
        deliverable: ph.detail,
        duration: ph.duration,
      })),
      inclusions: data.inclusions,
      exclusions: data.exclusions,
      inclusionsExtra: [],
      exclusionsExtra: [],
      masterPromptForHelium: "",
      generatedSql: "",
      status: "DRAFT",
      rawMeetingNotes: [
        `Sesión independiente creada desde cotización web ${row.proposal_code}`,
        `Empresa: ${row.company_name} · Contacto: ${row.contact_name} · Tel: ${row.phone}`,
        row.email ? `Correo: ${row.email}` : "",
        `Paquete de interés: ${packageLabel} · Total estimado: ${totalFormatted} Bs.`,
        row.notes ? `Notas del cliente: ${row.notes}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      targetBudgetBs: row.total_bs ? Number(row.total_bs) : null,
      messages: [
        {
          id: `c-${now.getTime()}`,
          sender: "copilot",
          time: formatBoliviaTime(now),
          text: [
            `Sesión abierta desde la cotización web ${row.proposal_code} de ${row.company_name} (${row.contact_name} · ${row.phone}).`,
            `Se precargaron ${activeCount} módulos activos (${optionalCount} opcionales en la propuesta), paquete ${packageLabel} (${totalFormatted} Bs.), hosting configurado${aiSelected ? " y plan de IA activo" : ""}.`,
            row.notes ? `Nota del cliente: "${row.notes}".` : "",
            "Desde aquí puedes ajustar el alcance, negociar precios o generar una nueva versión del PDF sin afectar chats anteriores.",
          ]
            .filter(Boolean)
            .join("\n\n"),
        },
      ],
    };

    const insertRes = await supabase
      .from("quotes_history")
      .insert(buildQuotesHistoryDbPayload(draft))
      .select("id")
      .single();

    if (insertRes.error || !insertRes.data) {
      return {
        success: false,
        error:
          insertRes.error?.message ??
          "No se pudo crear la nueva sesión en el Cotizador.",
      };
    }

    // Marcar automáticamente como REVISADA si seguía NUEVA
    if (row.status === "NUEVA") {
      await supabase
        .from("public_quotes")
        .update({ status: "REVISADA" })
        .eq("id", row.id);
    }

    const unreadRes = await supabase
      .from("public_quotes")
      .select("id", { count: "exact", head: true })
      .eq("status", "NUEVA");

    revalidatePath("/quotes");
    revalidatePath("/clients");
    revalidatePath("/dashboard");
    revalidatePath("/quoter");

    return {
      success: true,
      data: {
        quoteId: insertRes.data.id,
        unreadCount: Number(unreadRes.count ?? 0),
      },
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Error inesperado abriendo la cotización.",
    };
  }
}
