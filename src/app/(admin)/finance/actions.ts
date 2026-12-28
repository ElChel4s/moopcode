"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import type {
  CollectionActionLabel,
  CollectionLog,
  DbPaymentMethod,
  DevBalanceItem,
  ExpenseCategory,
  FinanceClientOption,
  FinanceWorkspaceData,
  FinancialMovement,
  HostingSubscription,
  HostingUrgency,
  IncomeCategory,
  MovementCategory,
  PaymentMethod,
} from "./_types";

const INCOME_CATEGORY_VALUES: readonly IncomeCategory[] = [
  "DEV_ANTICIPO",
  "DEV_SALDO",
  "HOSTING_MENSUAL",
  "AJUSTE_POST_GARANTIA",
  "MODULO_EXTRA",
];

const EXPENSE_CATEGORY_VALUES: readonly ExpenseCategory[] = [
  "VPS_INFRA",
  "DOMINIOS",
  "API_IA",
  "SUPABASE_PRO",
  "OTROS_GASTOS",
];

const ALL_CATEGORIES = [
  ...INCOME_CATEGORY_VALUES,
  ...EXPENSE_CATEGORY_VALUES,
] as const;

const createMovementSchema = z.object({
  type: z.enum(["ingreso", "gasto"]),
  category: z.enum(ALL_CATEGORIES),
  clientId: z.string().uuid().optional().or(z.literal("")),
  amountBs: z
    .number()
    .positive("El monto debe ser mayor a Bs. 0.")
    .max(10_000_000, "El monto excede el máximo permitido."),
  method: z.enum(["QR", "Transferencia", "Efectivo", "Tarjeta"]),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha inválido (AAAA-MM-DD)."),
  description: z
    .string()
    .trim()
    .min(2, "Escribe una nota breve descriptiva.")
    .max(250, "La nota no debe superar 250 caracteres."),
});

const uuidSchema = z.string().uuid("Identificador de cliente inválido.");

// -----------------------------------------------------------------------------
// Autenticación estricta de administrador
// -----------------------------------------------------------------------------
async function verifyFinanceUserIdentity() {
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
    throw new Error("Identidad no autorizada para Finanzas.");
  }

  return { supabase, user };
}

async function requireFinanceAdmin() {
  const { supabase, user } = await verifyFinanceUserIdentity();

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

// -----------------------------------------------------------------------------
// Helpers de formato y fechas en zona horaria Bolivia (America/La_Paz)
// -----------------------------------------------------------------------------
function getBoliviaTodayIso(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/La_Paz",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function formatShortDateEs(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const dt = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0)
  );
  return new Intl.DateTimeFormat("es-BO", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(dt);
}

function formatLogTimestampEs(iso: string): string {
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

function addOneMonthIsoDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return dateStr;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const targetYear = year + Math.floor(month / 12);
  const targetMonthZero = month % 12;
  const daysInTargetMonth = new Date(
    Date.UTC(targetYear, targetMonthZero + 1, 0)
  ).getUTCDate();
  const clampedDay = Math.min(day, daysInTargetMonth);
  const mm = String(targetMonthZero + 1).padStart(2, "0");
  const dd = String(clampedDay).padStart(2, "0");
  return `${targetYear}-${mm}-${dd}`;
}

function computeHostingUrgency(
  nextDueDate: string,
  todayIso: string,
  serviceStatus: string
): HostingUrgency {
  if (serviceStatus === "SUSPENDED_UNPAID") {
    return "Vencido";
  }
  const dueMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(nextDueDate.trim());
  const todMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso.trim());
  if (!dueMatch || !todMatch) {
    return serviceStatus === "WARNING_DUE" ? "Próximo" : "Cobrado";
  }
  const dueUtc = Date.UTC(
    Number(dueMatch[1]),
    Number(dueMatch[2]) - 1,
    Number(dueMatch[3])
  );
  const todUtc = Date.UTC(
    Number(todMatch[1]),
    Number(todMatch[2]) - 1,
    Number(todMatch[3])
  );
  const diffDays = Math.round((dueUtc - todUtc) / 86_400_000);

  if (diffDays < 0) return "Vencido";
  if (serviceStatus === "WARNING_DUE" || diffDays <= 7) return "Próximo";
  return "Cobrado";
}

function mapDbMethodToUi(method: string | null | undefined): PaymentMethod {
  switch (method) {
    case "TRANSFERENCIA":
      return "Transferencia";
    case "EFECTIVO":
      return "Efectivo";
    case "TARJETA":
      return "Tarjeta";
    case "QR":
    default:
      return "QR";
  }
}

function mapUiMethodToDb(method: PaymentMethod): DbPaymentMethod {
  switch (method) {
    case "Transferencia":
      return "TRANSFERENCIA";
    case "Efectivo":
      return "EFECTIVO";
    case "Tarjeta":
      return "TARJETA";
    case "QR":
    default:
      return "QR";
  }
}

function mapCollectionActionLabel(actionType: string): CollectionActionLabel {
  switch (actionType) {
    case "WHATSAPP_REMINDER_SENT":
      return "Recordatorio WhatsApp";
    case "STATUS_WARNING":
      return "Aviso de vencimiento";
    case "AUTO_SUSPENDED":
      return "Suspensión automática";
    case "REACTIVATED":
      return "Servicio reactivado";
    case "PAYMENT_RECEIVED":
    default:
      return "Pago recibido";
  }
}

// -----------------------------------------------------------------------------
// 1. CARGA REAL DE DATOS FINANCIEROS DESDE SUPABASE
// -----------------------------------------------------------------------------
export async function getFinanceWorkspaceDataAction(): Promise<
  | { success: true; data: FinanceWorkspaceData }
  | { success: false; error: string }
> {
  try {
    const { supabase } = await verifyFinanceUserIdentity();
    const todayIso = getBoliviaTodayIso();
    const currentMonthKey = todayIso.slice(0, 7);

    const [
      isAdminRes,
      clientsRes,
      ledgerRes,
      logsRes,
      pendingReceiptsRes,
    ] = await Promise.all([
      supabase.rpc("is_factory_admin"),
      supabase
        .from("clients_registry")
        .select(
          "id, business_name, city_department, client_config_json, dev_total_bs, dev_paid_bs, monthly_hosting_bs, next_due_date, service_status"
        )
        .order("business_name", { ascending: true }),
      supabase
        .from("agency_financial_ledger")
        .select(
          "id, client_id, entry_type, category, amount_bs, payment_method, description, transaction_date"
        )
        .order("transaction_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(300),
      supabase
        .from("billing_automation_logs")
        .select("id, client_id, action_type, amount_bs, message_payload, created_at")
        .order("created_at", { ascending: false })
        .limit(40),
      supabase
        .from("client_payment_receipts")
        .select("amount_bs")
        .eq("status", "PENDING"),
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

    if (ledgerRes.error) {
      return {
        success: false,
        error: `No se pudo leer agency_financial_ledger: ${ledgerRes.error.message}`,
      };
    }

    const clientNameById = new Map<string, string>();
    const clientOptions: FinanceClientOption[] = [];
    const devBalances: DevBalanceItem[] = [];
    const hostings: HostingSubscription[] = [];

    for (const c of clientsRes.data ?? []) {
      clientNameById.set(c.id, c.business_name);
      clientOptions.push({ id: c.id, name: c.business_name });

      const config = (c.client_config_json ?? {}) as {
        system_type?: string;
        hosting_mode?: string;
        lifecycle_stage?: string;
      };
      const totalBs = Number(c.dev_total_bs ?? 0);
      const paidBs = Number(c.dev_paid_bs ?? 0);
      const city = c.city_department ?? "La Paz";

      if (totalBs > 0 || paidBs > 0) {
        const remaining = Math.max(0, totalBs - paidBs);
        const dueLabel =
          remaining === 0
            ? "Liquidado"
            : c.service_status === "SUSPENDED_UNPAID"
              ? "En pausa por saldo"
              : config.lifecycle_stage || "Con saldo pendiente";

        devBalances.push({
          id: c.id,
          client: c.business_name,
          city,
          project: config.system_type?.trim() || "Sistema web modular",
          paidBs,
          totalBs,
          dueLabel,
        });
      }

      const hostingFee = Number(c.monthly_hosting_bs ?? 0);
      if (hostingFee > 0 && c.service_status !== "CANCELLED") {
        const nextDue = String(c.next_due_date ?? todayIso);
        hostings.push({
          id: c.id,
          client: c.business_name,
          city,
          planLabel: config.hosting_mode?.trim() || "Hosting gestionado MoopCode",
          feeBs: hostingFee,
          nextDueDate: nextDue,
          nextDueLabel: formatShortDateEs(nextDue),
          status: computeHostingUrgency(nextDue, todayIso, c.service_status),
        });
      }
    }

    const movements: FinancialMovement[] = (ledgerRes.data ?? []).map((row) => {
      const dateStr = String(row.transaction_date ?? todayIso);
      return {
        id: row.id,
        date: dateStr,
        monthKey: dateStr.slice(0, 7),
        description: row.description,
        clientId: row.client_id ?? undefined,
        client: row.client_id ? clientNameById.get(row.client_id) : undefined,
        type: row.entry_type === "EXPENSE" ? "gasto" : "ingreso",
        category: row.category as MovementCategory,
        method: mapDbMethodToUi(row.payment_method),
        amountBs: Number(row.amount_bs ?? 0),
      };
    });

    const collectionLogs: CollectionLog[] = (logsRes.data ?? []).map((log) => {
      const clientName = clientNameById.get(log.client_id) ?? "Cliente";
      const amountLabel =
        log.amount_bs !== null && log.amount_bs !== undefined
          ? `Bs. ${Number(log.amount_bs).toLocaleString("es-BO")}`
          : "";
      const detail =
        log.message_payload?.trim() ||
        (amountLabel ? `Operación registrada por ${amountLabel}.` : "Evento registrado.");

      return {
        id: log.id,
        timestamp: formatLogTimestampEs(log.created_at),
        client: clientName,
        action: mapCollectionActionLabel(log.action_type),
        detail,
      };
    });

    const pendingQrRows = pendingReceiptsRes.error
      ? []
      : (pendingReceiptsRes.data ?? []);
    const pendingQrReceiptsCount = pendingQrRows.length;
    const pendingQrReceiptsBs = pendingQrRows.reduce(
      (acc, r) => acc + Number(r.amount_bs ?? 0),
      0
    );

    return {
      success: true,
      data: {
        movements,
        devBalances,
        hostings,
        collectionLogs,
        clientOptions,
        pendingQrReceiptsCount,
        pendingQrReceiptsBs,
        todayIso,
        currentMonthKey,
      },
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudieron cargar los datos financieros.",
    };
  }
}

// -----------------------------------------------------------------------------
// 2. ANOTAR INGRESO O GASTO (+ ACTUALIZACIÓN AUTOMÁTICA DE DEV_PAID_BS)
// -----------------------------------------------------------------------------
export async function createFinancialMovementAction(
  input: z.infer<typeof createMovementSchema>
): Promise<{ success: true } | { success: false; error: string }> {
  const parsed = createMovementSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Datos inválidos al registrar el movimiento.",
    };
  }

  const d = parsed.data;
  const isIncome = d.type === "ingreso";

  if (
    isIncome &&
    !(INCOME_CATEGORY_VALUES as readonly string[]).includes(d.category)
  ) {
    return {
      success: false,
      error: "La categoría elegida no corresponde a un ingreso.",
    };
  }

  if (
    !isIncome &&
    !(EXPENSE_CATEGORY_VALUES as readonly string[]).includes(d.category)
  ) {
    return {
      success: false,
      error: "La categoría elegida no corresponde a un gasto.",
    };
  }

  try {
    const { supabase } = await requireFinanceAdmin();
    const resolvedClientId = d.clientId ? d.clientId : null;

    const { error: insertLedgerError } = await supabase
      .from("agency_financial_ledger")
      .insert({
        client_id: resolvedClientId,
        entry_type: isIncome ? "INCOME" : "EXPENSE",
        category: d.category,
        amount_bs: d.amountBs,
        payment_method: mapUiMethodToDb(d.method),
        description: d.description,
        transaction_date: d.date,
      });

    if (insertLedgerError) {
      return {
        success: false,
        error:
          insertLedgerError.message ||
          "No se pudo guardar el movimiento en agency_financial_ledger.",
      };
    }

    // Si es adelanto o saldo de desarrollo vinculado a un cliente, actualizar dev_paid_bs
    if (
      isIncome &&
      resolvedClientId &&
      (d.category === "DEV_ANTICIPO" || d.category === "DEV_SALDO")
    ) {
      const { data: client } = await supabase
        .from("clients_registry")
        .select("id, dev_total_bs, dev_paid_bs")
        .eq("id", resolvedClientId)
        .maybeSingle();

      if (client) {
        const totalBs = Number(client.dev_total_bs ?? 0);
        const currentPaid = Number(client.dev_paid_bs ?? 0);
        const updatedPaid =
          totalBs > 0
            ? Math.min(totalBs, currentPaid + d.amountBs)
            : currentPaid + d.amountBs;

        await supabase
          .from("clients_registry")
          .update({
            dev_paid_bs: updatedPaid,
            updated_at: new Date().toISOString(),
          })
          .eq("id", resolvedClientId);

        const categoryText =
          d.category === "DEV_ANTICIPO"
            ? "Adelanto de proyecto"
            : "Saldo de desarrollo";

        await supabase.from("billing_automation_logs").insert({
          client_id: resolvedClientId,
          action_type: "PAYMENT_RECEIVED",
          amount_bs: d.amountBs,
          message_payload: `${categoryText} registrado en Caja por Bs. ${d.amountBs.toLocaleString("es-BO")}.`,
        });
      }
    }

    revalidatePath("/finance");
    revalidatePath("/clients");
    return { success: true };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo registrar el movimiento.",
    };
  }
}

// -----------------------------------------------------------------------------
// 3. MARCAR HOSTING MENSUAL COMO COBRADO (+1 MES & REACTIVAR SI APLICA)
// -----------------------------------------------------------------------------
export async function markHostingPaidAction(
  clientId: string
): Promise<
  | { success: true; clientName: string; amountBs: number; nextDueDate: string }
  | { success: false; error: string }
> {
  const validId = uuidSchema.safeParse(clientId);
  if (!validId.success) {
    return { success: false, error: "Identificador de cliente inválido." };
  }

  try {
    const { supabase } = await requireFinanceAdmin();

    const { data: client, error: clientError } = await supabase
      .from("clients_registry")
      .select(
        "id, business_name, monthly_hosting_bs, next_due_date, service_status"
      )
      .eq("id", validId.data)
      .maybeSingle();

    if (clientError || !client) {
      return { success: false, error: "Cliente no encontrado." };
    }

    const feeBs = Number(client.monthly_hosting_bs ?? 0);
    if (feeBs <= 0) {
      return {
        success: false,
        error: "Este cliente no tiene una mensualidad de hosting configurada.",
      };
    }

    const todayIso = getBoliviaTodayIso();
    const currentDueDate = String(client.next_due_date ?? todayIso);
    const nextDueDate = addOneMonthIsoDate(currentDueDate);

    const { error: ledgerError } = await supabase
      .from("agency_financial_ledger")
      .insert({
        client_id: client.id,
        entry_type: "INCOME",
        category: "HOSTING_MENSUAL",
        amount_bs: feeBs,
        payment_method: "QR",
        description: `Cobro hosting mensual — ${client.business_name} (${formatShortDateEs(
          currentDueDate
        )})`,
        transaction_date: todayIso,
      });

    if (ledgerError) {
      return {
        success: false,
        error:
          ledgerError.message ||
          "No se pudo registrar el cobro en agency_financial_ledger.",
      };
    }

    const shouldReactivate =
      client.service_status === "WARNING_DUE" ||
      client.service_status === "SUSPENDED_UNPAID";

    const updatePayload: Record<string, unknown> = {
      next_due_date: nextDueDate,
      updated_at: new Date().toISOString(),
    };

    if (shouldReactivate) {
      updatePayload.service_status = "ACTIVE";
      updatePayload.suspension_message = "Licencia activa y verificada.";
    }

    const { error: updateError } = await supabase
      .from("clients_registry")
      .update(updatePayload)
      .eq("id", client.id);

    if (updateError) {
      return { success: false, error: updateError.message };
    }

    await supabase.from("billing_automation_logs").insert({
      client_id: client.id,
      action_type: "PAYMENT_RECEIVED",
      amount_bs: feeBs,
      message_payload: `Hosting mensual de Bs. ${feeBs.toLocaleString(
        "es-BO"
      )} cobrado. Próximo vencimiento: ${formatShortDateEs(nextDueDate)}.`,
    });

    revalidatePath("/finance");
    revalidatePath("/clients");
    return {
      success: true,
      clientName: client.business_name,
      amountBs: feeBs,
      nextDueDate,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo marcar el hosting como cobrado.",
    };
  }
}
