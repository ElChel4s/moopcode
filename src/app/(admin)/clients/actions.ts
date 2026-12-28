"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { decryptSecret, encryptSecret } from "@/core/security/vault-crypto";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import type {
  BackupRecord,
  ClientActivityLogItem,
  ClientConfigJson,
  ClientDocument,
  ClientDossierData,
  ClientOverviewItem,
  ClientsOverviewData,
  ClientTelemetryAlert,
  DbPipelineStage,
  DbServiceStatus,
  EnvSecretMetadata,
  HostingMode,
  InstalledModule,
  LifecycleStage,
  PaymentReceipt,
  PipelineStage,
  ProspectRecord,
  QaCategory,
  QaItem,
  ReceiptStatus,
  SecretAuditAction,
  ServiceStatus,
  SupportTicket,
  TelemetrySeverity,
  TicketKind,
  TicketPriority,
  TicketStatus,
} from "./_types";

// -----------------------------------------------------------------------------
// Helpers de autenticación estricta e IP del operador
// -----------------------------------------------------------------------------
async function verifyClientsUserIdentity() {
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    throw new Error("Sesión administrativa requerida.");
  }

  if (
    AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
    (!AUTH_CONFIG.allowedAdminUid || user.id !== AUTH_CONFIG.allowedAdminUid)
  ) {
    throw new Error("Identidad no autorizada para gestionar clientes.");
  }

  return { supabase, user };
}

async function requireClientsAdmin() {
  const { supabase, user } = await verifyClientsUserIdentity();

  const { data: isFactoryAdmin, error: rpcError } = await supabase.rpc(
    "is_factory_admin"
  );

  if (rpcError || isFactoryAdmin !== true) {
    throw new Error(
      "Permisos insuficientes: se requiere validación is_factory_admin()."
    );
  }

  return { supabase, user };
}

async function extractOperatorIp(): Promise<string | null> {
  try {
    const hdrs = await headers();
    const forwarded = hdrs.get("x-forwarded-for");
    return (
      forwarded?.split(",")[0]?.trim() ?? hdrs.get("x-real-ip") ?? "127.0.0.1"
    );
  } catch {
    return null;
  }
}

// -----------------------------------------------------------------------------
// Mapeos entre dominio UI y enums exactos de PostgreSQL
// -----------------------------------------------------------------------------
function mapDbStatusToUi(status: string): ServiceStatus {
  switch (status) {
    case "ACTIVE":
      return "Activo";
    case "WARNING_DUE":
      return "Por vencer";
    case "SUSPENDED_UNPAID":
    case "CANCELLED":
      return "Pausado";
    case "TRIAL":
    default:
      return "En prueba";
  }
}

function mapUiStatusToDb(status: ServiceStatus | DbServiceStatus): DbServiceStatus {
  switch (status) {
    case "ACTIVE":
    case "Activo":
      return "ACTIVE";
    case "WARNING_DUE":
    case "Por vencer":
      return "WARNING_DUE";
    case "SUSPENDED_UNPAID":
    case "Pausado":
      return "SUSPENDED_UNPAID";
    case "CANCELLED":
      return "CANCELLED";
    case "TRIAL":
    case "En prueba":
    default:
      return "TRIAL";
  }
}

function mapDbPipelineStageToUi(stage: string): PipelineStage {
  switch (stage) {
    case "DEMO_SCHEDULED":
      return "Demo";
    case "QUOTED":
      return "Cotizado";
    case "NEGOTIATION":
      return "Negociación";
    case "WON":
      return "Ganado";
    case "LEAD":
    default:
      return "Contacto";
  }
}

function mapDbQaCategoryToUi(category: string): QaCategory {
  switch (category) {
    case "FUNCIONAL":
      return "Funcional";
    case "INFRAESTRUCTURA":
      return "Infraestructura";
    case "DOCUMENTACION":
      return "Documentación";
    case "SEGURIDAD":
    default:
      return "Seguridad";
  }
}

function mapDbTicketTypeToUi(ticketType: string): TicketKind {
  return ticketType === "CHANGE_REQUEST"
    ? "Cambio / Nuevo módulo"
    : "Soporte / Error";
}

function mapUiTicketKindToDb(kind: TicketKind): "BUG_REPORT" | "CHANGE_REQUEST" {
  return kind === "Cambio / Nuevo módulo" ? "CHANGE_REQUEST" : "BUG_REPORT";
}

function mapDbTicketStatusToUi(status: string): TicketStatus {
  switch (status) {
    case "IN_PROGRESS":
      return "En progreso";
    case "RESOLVED":
      return "Resuelto";
    case "REJECTED":
      return "Rechazado";
    case "OPEN":
    default:
      return "Abierto";
  }
}

function mapUiTicketStatusToDb(
  status: TicketStatus
): "OPEN" | "IN_PROGRESS" | "RESOLVED" | "REJECTED" {
  switch (status) {
    case "En progreso":
      return "IN_PROGRESS";
    case "Resuelto":
      return "RESOLVED";
    case "Rechazado":
      return "REJECTED";
    case "Abierto":
    default:
      return "OPEN";
  }
}

function mapDbPriorityToUi(priority: string | null | undefined): TicketPriority {
  switch (priority) {
    case "ALTA":
      return "Alta";
    case "BAJA":
      return "Baja";
    case "MEDIA":
    default:
      return "Media";
  }
}

function mapUiPriorityToDb(
  priority: TicketPriority
): "ALTA" | "MEDIA" | "BAJA" {
  switch (priority) {
    case "Alta":
      return "ALTA";
    case "Baja":
      return "BAJA";
    case "Media":
    default:
      return "MEDIA";
  }
}

function mapDbReceiptStatusToUi(status: string): ReceiptStatus {
  switch (status) {
    case "VALIDATED":
      return "Validado";
    case "OBSERVED":
      return "Observado";
    case "PENDING":
    default:
      return "Por verificar";
  }
}

function mapDbDocType(docType: string): ClientDocument["category"] {
  switch (docType) {
    case "MANUAL_USUARIO":
      return "Manual de Usuario";
    case "DICCIONARIO_DATOS":
      return "Diccionario de Datos";
    case "ACTA_ENTREGA":
      return "Acta de Entrega";
    case "SRS_ALCANCE":
    default:
      return "Alcance SRS";
  }
}

function formatDateEs(isoOrDate: string | null | undefined): string {
  if (!isoOrDate) return "Sin fecha";
  try {
    return new Intl.DateTimeFormat("es-BO", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      timeZone: "America/La_Paz",
    }).format(new Date(isoOrDate));
  } catch {
    return isoOrDate;
  }
}

function formatDateTimeEs(iso: string | null | undefined): string {
  if (!iso) return "Sin fecha";
  try {
    return new Intl.DateTimeFormat("es-BO", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/La_Paz",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatSizeKb(fileSizeKb: number | null): string {
  if (fileSizeKb === null || !Number.isFinite(fileSizeKb) || fileSizeKb <= 0) {
    return "Snapshot R2";
  }
  if (fileSizeKb >= 1024) {
    return `${(fileSizeKb / 1024).toFixed(1)} MB`;
  }
  return `${Math.round(fileSizeKb)} KB`;
}

function generateClientCode(businessName: string): string {
  const clean = businessName
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase()
    .slice(0, 6);
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 4).toUpperCase();
  return `CLI-${clean || "PYME"}-${suffix}`;
}

function isMissingSchemaObjectError(message?: string | null): boolean {
  if (!message) return false;
  return (
    message.includes("does not exist") ||
    message.includes("Could not find") ||
    message.includes("schema cache")
  );
}

// -----------------------------------------------------------------------------
// Esquemas Zod
// -----------------------------------------------------------------------------
const uuidSchema = z.string().uuid("Identificador UUID inválido.");

const createClientSchema = z.object({
  businessName: z.string().trim().min(2, "Ingresa el nombre del negocio.").max(120),
  systemType: z.string().trim().max(140).optional(),
  rubro: z.string().trim().max(100).optional(),
  cityDepartment: z.string().trim().max(60).optional(),
  contactName: z.string().trim().max(100).optional(),
  contactWhatsapp: z.string().trim().max(40).optional(),
  appDomain: z.string().trim().max(160).optional(),
  lifecycleStage: z
    .enum(["Prospecto", "Cotizado", "En desarrollo", "Entregado"])
    .default("Prospecto"),
  devTotalBs: z.number().min(0).default(0),
  devPaidBs: z.number().min(0).default(0),
  hostingMode: z
    .enum([
      "Con hosting MoopCode",
      "Hosting propio del cliente",
      "Sin hosting aún",
    ])
    .default("Con hosting MoopCode"),
  monthlyHostingBs: z.number().min(0).default(75),
  nextDueDate: z.string().trim().optional(),
});

const updateKillSwitchSchema = z.object({
  service_status: z.enum([
    "TRIAL",
    "ACTIVE",
    "WARNING_DUE",
    "SUSPENDED_UNPAID",
    "CANCELLED",
    "Activo",
    "En prueba",
    "Por vencer",
    "Pausado",
  ]),
  suspension_message: z.string().trim().min(3, "Escribe un mensaje para el cliente.").max(600),
});

const createTicketSchema = z.object({
  subject: z.string().trim().min(3, "Ingresa el título del ticket.").max(180),
  description: z.string().trim().max(1000).optional(),
  kind: z.enum(["Soporte / Error", "Cambio / Nuevo módulo"]),
  priority: z.enum(["Alta", "Media", "Baja"]).default("Media"),
  estimatedBs: z.number().min(0).optional(),
  linkedQaId: z.string().uuid().optional().or(z.literal("")),
});

const secretKeySchema = z
  .string()
  .trim()
  .min(2, "Nombre de variable obligatorio.")
  .max(80)
  .regex(
    /^[A-Za-z_][A-Za-z0-9_]*$/,
    "La variable debe usar solo letras, números y guion bajo."
  );

interface RawClientRegistryRow {
  id: string;
  client_code: string;
  pipeline_id: string | null;
  business_name: string;
  rubro: string;
  contact_name: string;
  contact_whatsapp: string | null;
  city_department: string | null;
  portal_access_token: string;
  dev_progress_pct: number | null;
  hours_invested: number | null;
  app_domain: string | null;
  client_config_json: unknown;
  dev_total_bs: number | null;
  dev_paid_bs: number | null;
  monthly_hosting_bs: number | null;
  next_due_date: string | null;
  service_status: string | null;
  suspension_message: string | null;
  updated_at: string;
}

function mapRawClientToOverviewItem(
  row: RawClientRegistryRow,
  counts: {
    openTicketsCount: number;
    pendingReceiptsCount: number;
    openAlertsCount: number;
  }
): ClientOverviewItem {
  const config = (row.client_config_json ?? {}) as ClientConfigJson;
  const devTotalBs = Number(row.dev_total_bs ?? 0);
  const devPaidBs = Number(row.dev_paid_bs ?? 0);
  const usesHosting: HostingMode =
    config.hosting_mode ??
    (Number(row.monthly_hosting_bs ?? 0) > 0
      ? "Con hosting MoopCode"
      : "Sin hosting aún");
  const rawStatus = (row.service_status ?? "TRIAL") as DbServiceStatus;

  return {
    id: row.id,
    clientCode: row.client_code,
    name: row.business_name,
    systemType: config.system_type?.trim() || `Plataforma ${row.rubro}`,
    sector: row.rubro,
    city: row.city_department ?? "La Paz",
    contactName: row.contact_name,
    phone: row.contact_whatsapp || undefined,
    domain: row.app_domain || undefined,
    lifecycleStage:
      config.lifecycle_stage ??
      (rawStatus === "ACTIVE" || rawStatus === "WARNING_DUE"
        ? "Entregado"
        : "En desarrollo"),
    status: mapDbStatusToUi(rawStatus),
    rawServiceStatus: rawStatus,
    serviceMessage:
      row.suspension_message ??
      "Servicio pausado por mantenimiento de suscripción. Contacte a soporte para reactivar.",
    lastUpdatedAt: row.updated_at,
    progress: Number(row.dev_progress_pct ?? 0),
    hoursInvested: Number(row.hours_invested ?? 0),
    usesHosting,
    nextHostingDue:
      usesHosting === "Con hosting MoopCode"
        ? formatDateEs(row.next_due_date)
        : "No aplica",
    hostingFeeBs:
      usesHosting === "Con hosting MoopCode"
        ? Number(row.monthly_hosting_bs ?? 0)
        : 0,
    devTotalBs,
    devPaidBs,
    pendingDevBalanceBs: Math.max(0, devTotalBs - devPaidBs),
    portalToken: row.portal_access_token,
    openTicketsCount: counts.openTicketsCount,
    pendingReceiptsCount: counts.pendingReceiptsCount,
    openAlertsCount: counts.openAlertsCount,
  };
}

// -----------------------------------------------------------------------------
// 1A. CARGA LIGERA NIVEL 1 (/clients): TARJETAS, CONTADORES Y PIPELINE
// -----------------------------------------------------------------------------
export async function getClientsOverviewDataAction(): Promise<
  | { success: true; data: ClientsOverviewData }
  | { success: false; error: string }
> {
  try {
    const { supabase } = await verifyClientsUserIdentity();

    const [
      isAdminRes,
      clientsRes,
      pipelineRes,
      openTicketsRes,
      pendingReceiptsRes,
      openAlertsRes,
    ] = await Promise.all([
      supabase.rpc("is_factory_admin"),
      supabase
        .from("clients_registry")
        .select(
          "id, client_code, pipeline_id, business_name, rubro, contact_name, contact_whatsapp, city_department, portal_access_token, dev_progress_pct, hours_invested, app_domain, client_config_json, dev_total_bs, dev_paid_bs, monthly_hosting_bs, next_due_date, service_status, suspension_message, updated_at"
        )
        .order("created_at", { ascending: false }),
      supabase
        .from("sales_pipeline")
        .select(
          "id, prospect_name, business_name, rubro, contact_whatsapp, city_department, stage, estimated_value_bs, notes"
        )
        .neq("stage", "LOST")
        .order("created_at", { ascending: false }),
      supabase
        .from("client_tickets")
        .select("client_id, ticket_type")
        .in("status", ["OPEN", "IN_PROGRESS"]),
      supabase
        .from("client_payment_receipts")
        .select("client_id")
        .eq("status", "PENDING"),
      supabase
        .from("system_telemetry_logs")
        .select("client_code")
        .eq("resolved", false),
    ]);

    if (isAdminRes.error || isAdminRes.data !== true) {
      return {
        success: false,
        error:
          "Permisos insuficientes: se requiere validación is_factory_admin().",
      };
    }

    if (clientsRes.error) {
      return {
        success: false,
        error: `No se pudo leer clients_registry: ${clientsRes.error.message}`,
      };
    }

    let pendingMigrationNotice: string | null = null;
    if (
      pendingReceiptsRes.error &&
      isMissingSchemaObjectError(pendingReceiptsRes.error.message)
    ) {
      pendingMigrationNotice =
        "Ejecuta supabase/migrations/202612220001_clients_operations.sql en Supabase para habilitar comprobantes QR y columnas extendidas de tickets.";
    }

    const openTicketsCountByClient = new Map<string, number>();
    if (!openTicketsRes.error) {
      for (const row of openTicketsRes.data ?? []) {
        if (row.ticket_type === "PAYMENT_PROOF") continue;
        openTicketsCountByClient.set(
          row.client_id,
          (openTicketsCountByClient.get(row.client_id) ?? 0) + 1
        );
      }
    }

    const pendingReceiptsByClient = new Map<string, number>();
    if (!pendingReceiptsRes.error) {
      for (const row of pendingReceiptsRes.data ?? []) {
        pendingReceiptsByClient.set(
          row.client_id,
          (pendingReceiptsByClient.get(row.client_id) ?? 0) + 1
        );
      }
    }

    const openAlertsByClientCode = new Map<string, number>();
    if (!openAlertsRes.error) {
      for (const row of openAlertsRes.data ?? []) {
        openAlertsByClientCode.set(
          row.client_code,
          (openAlertsByClientCode.get(row.client_code) ?? 0) + 1
        );
      }
    }

    const linkedPipelineIds = new Set<string>();
    const clients: ClientOverviewItem[] = (
      (clientsRes.data ?? []) as RawClientRegistryRow[]
    ).map((row) => {
      if (row.pipeline_id) {
        linkedPipelineIds.add(row.pipeline_id);
      }
      return mapRawClientToOverviewItem(row, {
        openTicketsCount: openTicketsCountByClient.get(row.id) ?? 0,
        pendingReceiptsCount: pendingReceiptsByClient.get(row.id) ?? 0,
        openAlertsCount: openAlertsByClientCode.get(row.client_code) ?? 0,
      });
    });

    const prospects: ProspectRecord[] = (pipelineRes.data ?? [])
      .filter((p) => !linkedPipelineIds.has(p.id))
      .map((p) => ({
        id: p.id,
        name: p.business_name,
        sector: p.rubro,
        city: p.city_department ?? "La Paz",
        stage: mapDbPipelineStageToUi(p.stage),
        estimatedBs: Number(p.estimated_value_bs ?? 0),
        contact: p.prospect_name,
        phone: p.contact_whatsapp || undefined,
        nextStep: p.notes?.trim() || "Seguimiento comercial pendiente",
      }));

    return {
      success: true,
      data: {
        clients,
        prospects,
        pendingMigrationNotice,
      },
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudieron cargar los datos de clientes.",
    };
  }
}

// -----------------------------------------------------------------------------
// 1B. CARGA PARALELA DE EXPEDIENTE ÚNICO (/clients/[id])
// -----------------------------------------------------------------------------
export async function getClientDossierAction(
  clientId: string
): Promise<
  | { success: true; data: ClientDossierData }
  | { success: false; error: string }
> {
  const validId = uuidSchema.safeParse(clientId);
  if (!validId.success) {
    return {
      success: true,
      data: { client: null, pendingMigrationNotice: null },
    };
  }

  try {
    const { supabase } = await verifyClientsUserIdentity();
    const targetId = validId.data;

    const [
      isAdminRes,
      clientRes,
      modulesCatalogRes,
      installedModulesRes,
      secretsMetaRes,
      backupsRes,
      qaRes,
      docsRes,
      ticketsRes,
      receiptsRes,
      activityLogsRes,
      telemetryLogsRes,
    ] = await Promise.all([
      supabase.rpc("is_factory_admin"),
      supabase
        .from("clients_registry")
        .select(
          "id, client_code, pipeline_id, business_name, rubro, contact_name, contact_whatsapp, city_department, portal_access_token, dev_progress_pct, hours_invested, app_domain, client_config_json, dev_total_bs, dev_paid_bs, monthly_hosting_bs, next_due_date, service_status, suspension_message, updated_at"
        )
        .eq("id", targetId)
        .maybeSingle(),
      supabase.from("modules_catalog").select("slug, name"),
      supabase
        .from("client_installed_modules")
        .select(
          "id, module_slug, installed_tier, installed_version, agreed_price_bs"
        )
        .eq("client_id", targetId),
      // SOLO METADATA — nunca encrypted_payload/iv/auth_tag en carga inicial
      supabase
        .from("client_secrets_vault")
        .select("id, secret_label, updated_at")
        .eq("client_id", targetId)
        .order("updated_at", { ascending: false }),
      supabase
        .from("client_backups")
        .select(
          "id, storage_path, file_size_kb, backup_type, status, created_at"
        )
        .eq("client_id", targetId)
        .order("created_at", { ascending: false }),
      supabase
        .from("client_qa_checklists")
        .select("id, check_item, category, is_passed, notes")
        .eq("client_id", targetId)
        .order("category", { ascending: true }),
      supabase
        .from("client_delivery_docs")
        .select("id, doc_type, version, content_md, file_url, created_at")
        .eq("client_id", targetId)
        .order("created_at", { ascending: false }),
      supabase
        .from("client_tickets")
        .select(
          "id, code, ticket_type, subject, description, priority, estimated_bs, linked_qa_id, status, created_at"
        )
        .eq("client_id", targetId)
        .order("created_at", { ascending: false }),
      supabase
        .from("client_payment_receipts")
        .select(
          "id, concept, amount_bs, bank, reference_code, receipt_url, status, review_notes, created_at"
        )
        .eq("client_id", targetId)
        .order("created_at", { ascending: false }),
      supabase
        .from("client_activity_logs")
        .select("id, event_type, details, created_at")
        .eq("client_id", targetId)
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("system_telemetry_logs")
        .select(
          "id, client_code, severity, module_slug, error_message, resolved, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(100),
    ]);

    if (isAdminRes.error || isAdminRes.data !== true) {
      return {
        success: false,
        error:
          "Permisos insuficientes: se requiere validación is_factory_admin().",
      };
    }

    if (clientRes.error) {
      return {
        success: false,
        error: `No se pudo leer clients_registry: ${clientRes.error.message}`,
      };
    }

    if (!clientRes.data) {
      return {
        success: true,
        data: { client: null, pendingMigrationNotice: null },
      };
    }

    let pendingMigrationNotice: string | null = null;
    let rawTickets: Array<Record<string, unknown>> = [];

    if (ticketsRes.error) {
      if (isMissingSchemaObjectError(ticketsRes.error.message)) {
        pendingMigrationNotice =
          "Ejecuta supabase/migrations/202612220001_clients_operations.sql en Supabase para habilitar enlace QA, códigos TCK y comprobantes QR.";
        const fallbackTickets = await supabase
          .from("client_tickets")
          .select("id, ticket_type, subject, description, status, created_at")
          .eq("client_id", targetId)
          .order("created_at", { ascending: false });
        rawTickets = (fallbackTickets.data ?? []) as Array<
          Record<string, unknown>
        >;
      } else {
        return {
          success: false,
          error: `No se pudo leer client_tickets: ${ticketsRes.error.message}`,
        };
      }
    } else {
      rawTickets = (ticketsRes.data ?? []) as Array<Record<string, unknown>>;
    }

    let rawReceipts: Array<Record<string, unknown>> = [];
    if (receiptsRes.error) {
      if (isMissingSchemaObjectError(receiptsRes.error.message)) {
        pendingMigrationNotice =
          "Ejecuta supabase/migrations/202612220001_clients_operations.sql en Supabase para activar comprobantes QR y columnas extendidas de tickets.";
      }
    } else {
      rawReceipts = (receiptsRes.data ?? []) as Array<Record<string, unknown>>;
    }

    const clientRow = clientRes.data as RawClientRegistryRow;

    const moduleNameBySlug = new Map<string, string>();
    for (const mod of modulesCatalogRes.data ?? []) {
      moduleNameBySlug.set(mod.slug, mod.name);
    }

    const modules: InstalledModule[] = (installedModulesRes.data ?? []).map(
      (row) => ({
        id: row.id,
        name: moduleNameBySlug.get(row.module_slug) ?? row.module_slug,
        code: row.module_slug,
        tier:
          row.installed_tier === "PRO"
            ? "Pro"
            : row.installed_tier === "CONTROL"
              ? "Control"
              : "Esencial",
        version: row.installed_version,
        agreedPriceBs: Number(row.agreed_price_bs ?? 0),
      })
    );

    const secrets: EnvSecretMetadata[] = (secretsMetaRes.data ?? []).map(
      (row) => ({
        id: row.id,
        key: row.secret_label,
        type: row.secret_label.startsWith("NEXT_PUBLIC_") ? "public" : "secret",
        updatedAt: formatDateEs(row.updated_at),
      })
    );

    const backups: BackupRecord[] = (backupsRes.data ?? []).map((row) => ({
      id: row.id,
      date: formatDateTimeEs(row.created_at),
      size: formatSizeKb(
        row.file_size_kb !== null ? Number(row.file_size_kb) : null
      ),
      type:
        row.backup_type === "MANUAL"
          ? "Manual"
          : row.backup_type === "PRE_MIGRATION"
            ? "Pre-migración"
            : "Automático",
      status: row.status === "FAILED" ? "Fallido" : "Verificado",
      storagePath: row.storage_path,
    }));

    const qaChecklist: QaItem[] = (qaRes.data ?? []).map((row) => ({
      id: row.id,
      category: mapDbQaCategoryToUi(row.category),
      label: row.check_item,
      checked: Boolean(row.is_passed),
      notes: row.notes ?? null,
    }));

    const tickets: SupportTicket[] = [];
    rawTickets.forEach((row, idx) => {
      const ticketType = String(row.ticket_type ?? "BUG_REPORT");
      if (ticketType === "PAYMENT_PROOF") return;
      tickets.push({
        id: String(row.id),
        code:
          typeof row.code === "string" && row.code.trim().length > 0
            ? row.code
            : `TCK-${101 + idx}`,
        title: String(row.subject ?? ""),
        description:
          typeof row.description === "string" ? row.description : null,
        kind: mapDbTicketTypeToUi(ticketType),
        priority: mapDbPriorityToUi(
          typeof row.priority === "string" ? row.priority : null
        ),
        status: mapDbTicketStatusToUi(String(row.status ?? "OPEN")),
        date: formatDateEs(String(row.created_at ?? "")),
        estimatedBs:
          row.estimated_bs !== null && row.estimated_bs !== undefined
            ? Number(row.estimated_bs)
            : undefined,
        linkedQaId:
          typeof row.linked_qa_id === "string" ? row.linked_qa_id : undefined,
      });
    });

    const receipts: PaymentReceipt[] = rawReceipts.map((row) => ({
      id: String(row.id),
      concept: String(row.concept ?? ""),
      amountBs: Number(row.amount_bs ?? 0),
      date: formatDateEs(String(row.created_at ?? "")),
      reference: String(row.reference_code ?? ""),
      bank: String(row.bank ?? ""),
      receiptUrl: typeof row.receipt_url === "string" ? row.receipt_url : null,
      status: mapDbReceiptStatusToUi(String(row.status ?? "PENDING")),
      reviewNotes:
        typeof row.review_notes === "string" ? row.review_notes : null,
    }));

    const documents: ClientDocument[] = (docsRes.data ?? []).map((row) => {
      const category = mapDbDocType(row.doc_type);
      return {
        id: row.id,
        title: `${category} (v${row.version})`,
        category,
        version: row.version,
        updatedAt: formatDateEs(row.created_at),
        summary: row.content_md,
        fileUrl: row.file_url ?? null,
      };
    });

    const activityLogs: ClientActivityLogItem[] = !activityLogsRes.error
      ? (activityLogsRes.data ?? []).map((row) => ({
          id: row.id,
          eventType: row.event_type,
          details: row.details,
          createdAt: formatDateTimeEs(row.created_at),
        }))
      : [];

    const telemetryAlerts: ClientTelemetryAlert[] = !telemetryLogsRes.error
      ? (telemetryLogsRes.data ?? [])
          .filter((row) => row.client_code === clientRow.client_code)
          .map((row) => ({
            id: row.id,
            severity: row.severity as TelemetrySeverity,
            moduleSlug: row.module_slug ?? null,
            errorMessage: row.error_message,
            resolved: Boolean(row.resolved),
            createdAt: formatDateTimeEs(row.created_at),
          }))
      : [];

    const overview = mapRawClientToOverviewItem(clientRow, {
      openTicketsCount: tickets.filter(
        (t) => t.status !== "Resuelto" && t.status !== "Rechazado"
      ).length,
      pendingReceiptsCount: receipts.filter((r) => r.status === "Por verificar")
        .length,
      openAlertsCount: telemetryAlerts.filter((a) => !a.resolved).length,
    });

    return {
      success: true,
      data: {
        client: {
          ...overview,
          modules,
          secrets,
          backups,
          qaChecklist,
          tickets,
          receipts,
          documents,
          activityLogs,
          telemetryAlerts,
        },
        pendingMigrationNotice,
      },
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo cargar el expediente del cliente.",
    };
  }
}

// -----------------------------------------------------------------------------
// 2. CREAR CLIENTE, CONVERTIR PROSPECTO Y ACTUALIZAR ETAPA
// -----------------------------------------------------------------------------
export async function createClientAction(
  input: z.infer<typeof createClientSchema>
): Promise<
  | { success: true; clientId: string; businessName: string }
  | { success: false; error: string }
> {
  const parsed = createClientSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Datos inválidos al registrar cliente.",
    };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const d = parsed.data;
    const clientCode = generateClientCode(d.businessName);
    const serviceStatus: DbServiceStatus =
      d.lifecycleStage === "Entregado" ? "ACTIVE" : "TRIAL";

    const configJson: ClientConfigJson = {
      lifecycle_stage: d.lifecycleStage,
      system_type: d.systemType || "Sistema web modular a medida",
      hosting_mode: d.hostingMode,
    };

    const progressMap: Record<LifecycleStage, number> = {
      Prospecto: 10,
      Cotizado: 20,
      "En desarrollo": 40,
      Entregado: 100,
    };

    const insertPayload: Record<string, unknown> = {
      client_code: clientCode,
      business_name: d.businessName,
      rubro: d.rubro || "PyMe Comercial",
      contact_name: d.contactName || "Por asignar",
      contact_whatsapp: d.contactWhatsapp || "Sin WhatsApp",
      city_department: d.cityDepartment || "La Paz",
      app_domain: d.appDomain || null,
      client_config_json: configJson,
      dev_progress_pct: progressMap[d.lifecycleStage],
      dev_total_bs: d.devTotalBs,
      dev_paid_bs: d.devPaidBs,
      monthly_hosting_bs:
        d.hostingMode === "Con hosting MoopCode" ? d.monthlyHostingBs : 0,
      service_status: serviceStatus,
      suspension_message:
        serviceStatus === "ACTIVE"
          ? "Licencia activa y verificada."
          : "Entorno inicial de prueba habilitado.",
    };

    if (d.nextDueDate && /^\d{4}-\d{2}-\d{2}$/.test(d.nextDueDate)) {
      insertPayload.next_due_date = d.nextDueDate;
    }

    const { data: created, error: insertError } = await supabase
      .from("clients_registry")
      .insert(insertPayload)
      .select("id, business_name")
      .single();

    if (insertError || !created) {
      return {
        success: false,
        error:
          insertError?.message || "No se pudo registrar el cliente en Supabase.",
      };
    }

    // Checklist QA inicial + módulo core auth-rbac si existe en catálogo
    await Promise.all([
      supabase.from("client_qa_checklists").insert([
        {
          client_id: created.id,
          category: "SEGURIDAD",
          check_item: "Políticas RLS activas en todas las tablas del cliente",
          is_passed: false,
        },
        {
          client_id: created.id,
          category: "INFRAESTRUCTURA",
          check_item: "Configurar respaldo automático en Cloudflare R2",
          is_passed: false,
        },
      ]),
      supabase
        .from("modules_catalog")
        .select("slug, current_version")
        .eq("slug", "auth-rbac")
        .maybeSingle()
        .then(async ({ data: authMod }) => {
          if (!authMod) return;
          await supabase.from("client_installed_modules").insert({
            client_id: created.id,
            module_slug: authMod.slug,
            installed_tier: "ESENCIAL",
            installed_version: authMod.current_version,
            agreed_price_bs: 0,
          });
        }),
    ]);

    revalidatePath("/clients", "layout");
    return {
      success: true,
      clientId: created.id,
      businessName: created.business_name,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Error inesperado al crear el cliente.",
    };
  }
}

export async function convertProspectToClientAction(
  prospectId: string
): Promise<
  | { success: true; clientId: string; businessName: string }
  | { success: false; error: string }
> {
  const validId = uuidSchema.safeParse(prospectId);
  if (!validId.success) {
    return { success: false, error: validId.error.issues[0]?.message ?? "ID inválido." };
  }

  try {
    const { supabase } = await requireClientsAdmin();

    const { data: prospect, error: prospectError } = await supabase
      .from("sales_pipeline")
      .select(
        "id, prospect_name, business_name, rubro, contact_whatsapp, city_department, estimated_value_bs"
      )
      .eq("id", validId.data)
      .maybeSingle();

    if (prospectError || !prospect) {
      return { success: false, error: "No se encontró el prospecto indicado." };
    }

    const { data: existingLink } = await supabase
      .from("clients_registry")
      .select("id")
      .eq("pipeline_id", prospect.id)
      .maybeSingle();

    if (existingLink) {
      return {
        success: false,
        error: "Este prospecto ya fue convertido a cliente previamente.",
      };
    }

    const configJson: ClientConfigJson = {
      lifecycle_stage: "En desarrollo",
      system_type: "Sistema modular cotizado",
      hosting_mode: "Con hosting MoopCode",
    };

    const { data: created, error: createError } = await supabase
      .from("clients_registry")
      .insert({
        client_code: generateClientCode(prospect.business_name),
        pipeline_id: prospect.id,
        business_name: prospect.business_name,
        rubro: prospect.rubro,
        contact_name: prospect.prospect_name,
        contact_whatsapp: prospect.contact_whatsapp || "Sin WhatsApp",
        city_department: prospect.city_department || "La Paz",
        client_config_json: configJson,
        dev_progress_pct: 10,
        hours_invested: 0,
        dev_total_bs: Number(prospect.estimated_value_bs ?? 0),
        dev_paid_bs: 0,
        monthly_hosting_bs: 280,
        service_status: "TRIAL",
        suspension_message:
          "Bienvenido. Tu entorno modular está en fase de preparación.",
      })
      .select("id, business_name")
      .single();

    if (createError || !created) {
      return {
        success: false,
        error:
          createError?.message ||
          "No se pudo convertir el prospecto en cliente.",
      };
    }

    await Promise.all([
      supabase
        .from("sales_pipeline")
        .update({
          stage: "WON" satisfies DbPipelineStage,
          updated_at: new Date().toISOString(),
        })
        .eq("id", prospect.id),
      supabase.from("client_qa_checklists").insert({
        client_id: created.id,
        category: "SEGURIDAD",
        check_item: "Crear bóveda AES-256-GCM inicial y políticas RLS",
        is_passed: false,
      }),
    ]);

    revalidatePath("/clients", "layout");
    return {
      success: true,
      clientId: created.id,
      businessName: created.business_name,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo convertir el prospecto.",
    };
  }
}

export async function updateClientLifecycleAction(
  clientId: string,
  stage: LifecycleStage
): Promise<{ success: true } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(clientId);
  if (!validId.success) {
    return { success: false, error: "ID de cliente inválido." };
  }

  try {
    const { supabase } = await requireClientsAdmin();

    const { data: current, error: fetchError } = await supabase
      .from("clients_registry")
      .select("client_config_json")
      .eq("id", validId.data)
      .maybeSingle();

    if (fetchError || !current) {
      return { success: false, error: "Cliente no encontrado." };
    }

    const nextConfig: ClientConfigJson = {
      ...((current.client_config_json ?? {}) as ClientConfigJson),
      lifecycle_stage: stage,
    };

    const { error: updateError } = await supabase
      .from("clients_registry")
      .update({
        client_config_json: nextConfig,
        updated_at: new Date().toISOString(),
      })
      .eq("id", validId.data);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    revalidatePath("/clients", "layout");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "Error al actualizar la etapa.",
    };
  }
}

// -----------------------------------------------------------------------------
// 3. KILL-SWITCH REMOTO
// -----------------------------------------------------------------------------
export async function updateKillSwitchAction(
  clientId: string,
  input: {
    service_status: ServiceStatus | DbServiceStatus;
    suspension_message: string;
  }
): Promise<{ success: true; dbStatus: DbServiceStatus } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(clientId);
  const parsed = updateKillSwitchSchema.safeParse(input);

  if (!validId.success || !parsed.success) {
    return {
      success: false,
      error:
        (!validId.success && "ID de cliente inválido.") ||
        parsed.error?.issues[0]?.message ||
        "Parámetros de Kill-Switch inválidos.",
    };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const dbStatus = mapUiStatusToDb(parsed.data.service_status);

    const { error: updateError } = await supabase
      .from("clients_registry")
      .update({
        service_status: dbStatus,
        suspension_message: parsed.data.suspension_message,
        updated_at: new Date().toISOString(),
      })
      .eq("id", validId.data);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    await supabase.from("client_activity_logs").insert({
      client_id: validId.data,
      event_type: "MANUAL_OVERRIDE",
      details: `Estado Kill-Switch actualizado a ${dbStatus}`,
      metadata: { service_status: dbStatus },
    });

    revalidatePath("/clients", "layout");
    return { success: true, dbStatus };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el Kill-Switch.",
    };
  }
}

// -----------------------------------------------------------------------------
// 4. OPERACIONES: CHECKLIST QA, TICKETS Y COMPROBANTES QR
// -----------------------------------------------------------------------------
export async function toggleQaCheckItemAction(
  checkId: string,
  isPassed: boolean
): Promise<{ success: true } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(checkId);
  if (!validId.success) {
    return { success: false, error: "ID de ítem QA inválido." };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const { error } = await supabase
      .from("client_qa_checklists")
      .update({
        is_passed: isPassed,
        checked_at: isPassed ? new Date().toISOString() : null,
      })
      .eq("id", validId.data);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/clients", "layout");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "No se pudo actualizar el ítem QA.",
    };
  }
}

export async function createTicketAction(
  clientId: string,
  input: z.infer<typeof createTicketSchema>
): Promise<{ success: true; code: string } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(clientId);
  const parsed = createTicketSchema.safeParse(input);

  if (!validId.success || !parsed.success) {
    return {
      success: false,
      error:
        (!validId.success && "ID de cliente inválido.") ||
        parsed.error?.issues[0]?.message ||
        "Datos de ticket inválidos.",
    };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const { count } = await supabase
      .from("client_tickets")
      .select("id", { count: "exact", head: true })
      .eq("client_id", validId.data);

    const code = `TCK-${101 + (count ?? 0)}`;
    const d = parsed.data;

    const { error } = await supabase.from("client_tickets").insert({
      client_id: validId.data,
      code,
      ticket_type: mapUiTicketKindToDb(d.kind),
      subject: d.subject,
      description: d.description || null,
      priority: mapUiPriorityToDb(d.priority),
      estimated_bs:
        d.kind === "Cambio / Nuevo módulo" &&
        d.estimatedBs !== undefined &&
        d.estimatedBs > 0
          ? d.estimatedBs
          : null,
      linked_qa_id: d.linkedQaId ? d.linkedQaId : null,
      status: "OPEN",
    });

    if (error) {
      return {
        success: false,
        error: isMissingSchemaObjectError(error.message)
          ? "Ejecuta primero la migración SQL 202612220001_clients_operations.sql en Supabase."
          : error.message,
      };
    }

    revalidatePath("/clients", "layout");
    return { success: true, code };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "No se pudo crear el ticket.",
    };
  }
}

export async function linkExistingTicketToQaAction(
  ticketId: string,
  qaId: string
): Promise<{ success: true } | { success: false; error: string }> {
  const validTicketId = uuidSchema.safeParse(ticketId);
  const validQaId = uuidSchema.safeParse(qaId);
  if (!validTicketId.success || !validQaId.success) {
    return { success: false, error: "Identificadores de ticket o QA inválidos." };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const { error } = await supabase
      .from("client_tickets")
      .update({ linked_qa_id: validQaId.data })
      .eq("id", validTicketId.data);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/clients", "layout");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "No se pudo vincular el ticket.",
    };
  }
}

export async function updateTicketStatusAction(
  ticketId: string,
  status: TicketStatus
): Promise<{ success: true } | { success: false; error: string }> {
  const validTicketId = uuidSchema.safeParse(ticketId);
  if (!validTicketId.success) {
    return { success: false, error: "ID de ticket inválido." };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const dbStatus = mapUiTicketStatusToDb(status);

    const { error } = await supabase
      .from("client_tickets")
      .update({
        status: dbStatus,
        resolved_at: dbStatus === "RESOLVED" ? new Date().toISOString() : null,
      })
      .eq("id", validTicketId.data);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/clients", "layout");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo actualizar el estado del ticket.",
    };
  }
}

export async function approveReceiptAction(receiptId: string): Promise<
  | {
      success: true;
      clientId: string;
      clientName: string;
      clientWasPaused: boolean;
    }
  | { success: false; error: string }
> {
  const validId = uuidSchema.safeParse(receiptId);
  if (!validId.success) {
    return { success: false, error: "ID de comprobante inválido." };
  }

  try {
    const { supabase } = await requireClientsAdmin();

    const { data: receipt, error: fetchError } = await supabase
      .from("client_payment_receipts")
      .select("id, client_id")
      .eq("id", validId.data)
      .maybeSingle();

    if (fetchError || !receipt) {
      return { success: false, error: "Comprobante no encontrado." };
    }

    const { error: updateError } = await supabase
      .from("client_payment_receipts")
      .update({
        status: "VALIDATED",
        review_notes: null,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", validId.data);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    const { data: client } = await supabase
      .from("clients_registry")
      .select("id, business_name, service_status")
      .eq("id", receipt.client_id)
      .maybeSingle();

    const clientWasPaused =
      client?.service_status === "SUSPENDED_UNPAID" ||
      client?.service_status === "WARNING_DUE";

    revalidatePath("/clients", "layout");
    return {
      success: true,
      clientId: receipt.client_id,
      clientName: client?.business_name ?? "el cliente",
      clientWasPaused,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo aprobar el comprobante QR.",
    };
  }
}

export async function observeReceiptAction(
  receiptId: string,
  note: string
): Promise<{ success: true } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(receiptId);
  const trimmedNote = note.trim();
  if (!validId.success || trimmedNote.length < 3) {
    return {
      success: false,
      error: "Ingresa una observación clara de al menos 3 caracteres.",
    };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const { error } = await supabase
      .from("client_payment_receipts")
      .update({
        status: "OBSERVED",
        review_notes: trimmedNote,
        reviewed_at: new Date().toISOString(),
      })
      .eq("id", validId.data);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/clients", "layout");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo observar el comprobante QR.",
    };
  }
}

// -----------------------------------------------------------------------------
// 5. BÓVEDA .ENV CIFRADA CON AES-256-GCM + AUDITORÍA EN SECRETS_ACCESS_LOGS
// -----------------------------------------------------------------------------
async function persistEncryptedSecret(params: {
  clientId: string;
  key: string;
  plainValue: string;
  ipAddress: string | null;
}) {
  const { supabase } = await requireClientsAdmin();
  const normalizedKey = params.key.trim().toUpperCase();
  const encrypted = encryptSecret(params.plainValue);
  const nowIso = new Date().toISOString();

  const { data: existing } = await supabase
    .from("client_secrets_vault")
    .select("id")
    .eq("client_id", params.clientId)
    .eq("secret_label", normalizedKey)
    .maybeSingle();

  if (existing) {
    const { error } = await supabase
      .from("client_secrets_vault")
      .update({
        encrypted_payload: encrypted.encrypted_payload,
        encryption_iv: encrypted.encryption_iv,
        encryption_auth_tag: encrypted.encryption_auth_tag,
        updated_at: nowIso,
      })
      .eq("id", existing.id);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase.from("client_secrets_vault").insert({
      client_id: params.clientId,
      secret_label: normalizedKey,
      encrypted_payload: encrypted.encrypted_payload,
      encryption_iv: encrypted.encryption_iv,
      encryption_auth_tag: encrypted.encryption_auth_tag,
      updated_at: nowIso,
    });
    if (error) throw new Error(error.message);
  }

  await supabase.from("secrets_access_logs").insert({
    client_id: params.clientId,
    secret_label: normalizedKey,
    action: "UPDATED" satisfies SecretAuditAction,
    ip_address: params.ipAddress,
  });
}

export async function upsertClientSecretAction(
  clientId: string,
  key: string,
  plainValue: string
): Promise<{ success: true; key: string } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(clientId);
  const validKey = secretKeySchema.safeParse(key);

  if (!validId.success || !validKey.success || plainValue.trim().length === 0) {
    return {
      success: false,
      error:
        (!validId.success && "ID de cliente inválido.") ||
        validKey.error?.issues[0]?.message ||
        "Ingresa un valor válido para la variable.",
    };
  }

  try {
    const ipAddress = await extractOperatorIp();
    await persistEncryptedSecret({
      clientId: validId.data,
      key: validKey.data,
      plainValue: plainValue.trim(),
      ipAddress,
    });

    revalidatePath("/clients", "layout");
    return { success: true, key: validKey.data.trim().toUpperCase() };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo cifrar y guardar el secreto.",
    };
  }
}

export async function importClientEnvBlockAction(
  clientId: string,
  envBlockText: string
): Promise<{ success: true; importedCount: number } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(clientId);
  if (!validId.success) {
    return { success: false, error: "ID de cliente inválido." };
  }

  const lines = envBlockText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#") && line.includes("="));

  if (lines.length === 0) {
    return {
      success: false,
      error: "No se detectaron líneas con el formato CLAVE=valor.",
    };
  }

  try {
    const ipAddress = await extractOperatorIp();
    let importedCount = 0;

    for (const line of lines) {
      const idx = line.indexOf("=");
      const rawKey = line.slice(0, idx).trim();
      let rawVal = line.slice(idx + 1).trim();

      if (
        (rawVal.startsWith('"') && rawVal.endsWith('"')) ||
        (rawVal.startsWith("'") && rawVal.endsWith("'"))
      ) {
        rawVal = rawVal.slice(1, -1);
      }

      const validKey = secretKeySchema.safeParse(rawKey);
      if (!validKey.success || rawVal.length === 0) {
        continue;
      }

      await persistEncryptedSecret({
        clientId: validId.data,
        key: validKey.data,
        plainValue: rawVal,
        ipAddress,
      });
      importedCount += 1;
    }

    if (importedCount === 0) {
      return {
        success: false,
        error: "Ninguna línea tenía un nombre de variable y valor válidos.",
      };
    }

    revalidatePath("/clients", "layout");
    return { success: true, importedCount };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo importar el bloque .env.",
    };
  }
}

export async function revealClientSecretAction(
  secretId: string,
  actionType: "VIEWED" | "COPIED"
): Promise<
  | { success: true; key: string; value: string }
  | { success: false; error: string }
> {
  const validId = uuidSchema.safeParse(secretId);
  if (!validId.success) {
    return { success: false, error: "Identificador de secreto inválido." };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const ipAddress = await extractOperatorIp();

    const { data: row, error } = await supabase
      .from("client_secrets_vault")
      .select(
        "id, client_id, secret_label, encrypted_payload, encryption_iv, encryption_auth_tag"
      )
      .eq("id", validId.data)
      .maybeSingle();

    if (error || !row) {
      return { success: false, error: "Secreto no encontrado en la bóveda." };
    }

    const plainText = decryptSecret({
      encrypted_payload: row.encrypted_payload,
      encryption_iv: row.encryption_iv,
      encryption_auth_tag: row.encryption_auth_tag,
    });

    await supabase.from("secrets_access_logs").insert({
      client_id: row.client_id,
      secret_label: row.secret_label,
      action: actionType,
      ip_address: ipAddress,
    });

    return {
      success: true,
      key: row.secret_label,
      value: plainText,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Error al descifrar la variable solicitada.",
    };
  }
}

// -----------------------------------------------------------------------------
// 6. RESPALDOS MANUALES R2
// -----------------------------------------------------------------------------
export async function registerManualBackupAction(
  clientId: string
): Promise<{ success: true } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(clientId);
  if (!validId.success) {
    return { success: false, error: "ID de cliente inválido." };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const { data: client, error: clientError } = await supabase
      .from("clients_registry")
      .select("id, client_code")
      .eq("id", validId.data)
      .maybeSingle();

    if (clientError || !client) {
      return { success: false, error: "Cliente no encontrado." };
    }

    const timestampSlug = new Date().toISOString().replace(/[:.]/g, "-");
    const storagePath = `clients/${client.client_code.toLowerCase()}/backups/manual-${timestampSlug}.sql.gz`;

    const { error: insertError } = await supabase
      .from("client_backups")
      .insert({
        client_id: client.id,
        storage_path: storagePath,
        file_size_kb: null,
        backup_type: "MANUAL",
        status: "SUCCESS",
      });

    if (insertError) {
      return { success: false, error: insertError.message };
    }

    revalidatePath("/clients", "layout");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo registrar el respaldo manual.",
    };
  }
}

// -----------------------------------------------------------------------------
// 7. RESOLVER ALERTAS TÉCNICAS DE TELEMETRÍA DEL CLIENTE
// -----------------------------------------------------------------------------
export async function resolveTelemetryAlertAction(
  alertId: string
): Promise<{ success: true } | { success: false; error: string }> {
  const validId = uuidSchema.safeParse(alertId);
  if (!validId.success) {
    return { success: false, error: "ID de alerta inválido." };
  }

  try {
    const { supabase } = await requireClientsAdmin();
    const { error } = await supabase
      .from("system_telemetry_logs")
      .update({ resolved: true })
      .eq("id", validId.data);

    if (error) {
      return { success: false, error: error.message };
    }

    revalidatePath("/clients", "layout");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo resolver la alerta técnica.",
    };
  }
}
