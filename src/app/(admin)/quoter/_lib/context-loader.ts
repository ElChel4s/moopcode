import type { createServerSupabase } from "@/core/supabase/server";
import type {
  CatalogModuleSummary,
  KnownClientSummary,
} from "../_types";
import type { RawQuoteHistoryRow } from "./proposal-helpers";

type SupabaseServerClient = Awaited<ReturnType<typeof createServerSupabase>>;

const EXTENDED_QUOTES_SELECT =
  "id, quote_code, prospect_name, rubro, raw_meeting_notes, target_budget_bs, recommended_modules, total_quoted_bs, generated_proposal_md, generated_sql_adapted, generated_ide_prompt, status, messages_json, proposal_state_json, created_at, updated_at";

const LEGACY_QUOTES_SELECT =
  "id, prospect_name, rubro, raw_meeting_notes, target_budget_bs, recommended_modules, total_quoted_bs, generated_proposal_md, generated_sql_adapted, generated_ide_prompt, status, created_at";

export function isMissingMigrationColumnError(error: {
  code?: string | null;
  message?: string | null;
} | null): boolean {
  if (!error) return false;
  if (error.code === "42703") return true;
  const msg = (error.message ?? "").toLowerCase();
  return (
    msg.includes("quote_code") ||
    msg.includes("messages_json") ||
    msg.includes("proposal_state_json") ||
    msg.includes("updated_at")
  );
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseTiersPricing(raw: unknown): Record<string, number> {
  const obj = asRecord(raw);
  const out: Record<string, number> = {};
  for (const [key, val] of Object.entries(obj)) {
    const num = Number(val);
    if (Number.isFinite(num)) {
      out[key] = num;
    }
  }
  return out;
}

export async function loadCatalogAndClientsContext(
  supabase: SupabaseServerClient
): Promise<{
  catalogModules: CatalogModuleSummary[];
  knownClients: KnownClientSummary[];
  contextError: string | null;
}> {
  const [modulesRes, clientsRes] = await Promise.all([
    supabase
      .from("modules_catalog")
      .select(
        "id, slug, name, category, commercial_description, technical_description, current_version, tiers_pricing, dependencies, is_active"
      )
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    supabase
      .from("clients_registry")
      .select(
        "id, client_code, business_name, rubro, contact_name, contact_whatsapp, city_department, client_config_json, monthly_hosting_bs, service_status"
      )
      .order("created_at", { ascending: false }),
  ]);

  if (modulesRes.error) {
    return {
      catalogModules: [],
      knownClients: [],
      contextError: `No se pudo leer modules_catalog: ${modulesRes.error.message}`,
    };
  }

  if (clientsRes.error) {
    return {
      catalogModules: [],
      knownClients: [],
      contextError: `No se pudo leer clients_registry: ${clientsRes.error.message}`,
    };
  }

  const catalogModules: CatalogModuleSummary[] = (modulesRes.data ?? []).map(
    (row) => ({
      id: row.id,
      slug: row.slug,
      name: row.name,
      category: row.category,
      commercialDescription: row.commercial_description ?? "",
      technicalDescription: row.technical_description ?? "",
      tiersPricing: parseTiersPricing(row.tiers_pricing),
      dependencies: Array.isArray(row.dependencies)
        ? row.dependencies.filter((d): d is string => typeof d === "string")
        : [],
      currentVersion: row.current_version ?? "1.0.0",
    })
  );

  const knownClients: KnownClientSummary[] = (clientsRes.data ?? []).map(
    (row) => {
      const cfg = asRecord(row.client_config_json);
      return {
        id: row.id,
        clientCode: row.client_code ?? "",
        businessName: row.business_name ?? "",
        rubro: row.rubro ?? "General",
        contactName: row.contact_name ?? "",
        contactWhatsapp: row.contact_whatsapp ?? "",
        cityDepartment: row.city_department ?? "",
        systemType:
          typeof cfg.system_type === "string" && cfg.system_type.trim()
            ? cfg.system_type
            : "Sistema a medida",
        hostingMode:
          typeof cfg.hosting_mode === "string" && cfg.hosting_mode.trim()
            ? cfg.hosting_mode
            : Number(row.monthly_hosting_bs ?? 0) > 0
            ? "VPS MoopCode"
            : "Servidor propio",
        monthlyHostingBs: Number(row.monthly_hosting_bs ?? 0),
        serviceStatus: row.service_status ?? "ACTIVE",
      };
    }
  );

  return { catalogModules, knownClients, contextError: null };
}

export async function fetchQuotesHistoryRows(supabase: SupabaseServerClient): Promise<{
  rows: RawQuoteHistoryRow[];
  pendingMigrationNotice: string | null;
  errorMessage: string | null;
}> {
  const extendedRes = await supabase
    .from("quotes_history")
    .select(EXTENDED_QUOTES_SELECT)
    .order("updated_at", { ascending: false })
    .order("created_at", { ascending: false });

  if (!extendedRes.error) {
    return {
      rows: (extendedRes.data ?? []) as RawQuoteHistoryRow[],
      pendingMigrationNotice: null,
      errorMessage: null,
    };
  }

  if (isMissingMigrationColumnError(extendedRes.error)) {
    const legacyRes = await supabase
      .from("quotes_history")
      .select(LEGACY_QUOTES_SELECT)
      .order("created_at", { ascending: false });

    if (legacyRes.error) {
      return {
        rows: [],
        pendingMigrationNotice: null,
        errorMessage: `No se pudo leer quotes_history: ${legacyRes.error.message}`,
      };
    }

    return {
      rows: (legacyRes.data ?? []) as RawQuoteHistoryRow[],
      pendingMigrationNotice:
        "Falta ejecutar la migración SQL 202612250001_quoter_chat_state.sql en Supabase para guardar mensajes de chat y chips de memoria en quotes_history.",
      errorMessage: null,
    };
  }

  return {
    rows: [],
    pendingMigrationNotice: null,
    errorMessage: `No se pudo leer quotes_history: ${extendedRes.error.message}`,
  };
}

export async function fetchSingleQuoteRow(
  supabase: SupabaseServerClient,
  quoteId: string
): Promise<{
  row: RawQuoteHistoryRow | null;
  migrationMissing: boolean;
  errorMessage: string | null;
}> {
  const res = await supabase
    .from("quotes_history")
    .select(EXTENDED_QUOTES_SELECT)
    .eq("id", quoteId)
    .maybeSingle();

  if (!res.error) {
    return {
      row: (res.data as RawQuoteHistoryRow | null) ?? null,
      migrationMissing: false,
      errorMessage: null,
    };
  }

  if (isMissingMigrationColumnError(res.error)) {
    return {
      row: null,
      migrationMissing: true,
      errorMessage:
        "Falta ejecutar la migración SQL 202612250001_quoter_chat_state.sql en Supabase.",
    };
  }

  return {
    row: null,
    migrationMissing: false,
    errorMessage: res.error.message,
  };
}
