"use server";

// =============================================================================
// MOOPCODE MODULE :: trx-core v1.0.0
// Server Actions para Next.js App Router.
// Usa adaptador `mock` por defecto cuando no hay contexto de organización en
// Supabase (ideal para /lab) y `supabase` cuando está configurado/conectado.
// =============================================================================

import { createServerSupabase } from "@/core/supabase/server";
import {
  createMockTrxRepository,
  MOCK_TRX_ACTOR_ID,
  MOCK_TRX_ORG_ID,
} from "./adapters/mock";
import type {
  AuditLogListFilters,
  CreateOrderRepositoryInput,
  DailyReportResult,
  OrderDetail,
  RefundPaymentInput,
  SessionListFilters,
  TrxRepository,
  UpdateAccountPatch,
  UpdateCategoryPatch,
  UpdateOrderPatch,
} from "./adapters/repository";
import { createSupabaseTrxRepository } from "./adapters/supabase";
import type {
  CashSessionSummary,
  CategoryKind,
  CreateAccountInput,
  CreateCategoryInput,
  CreateOrderResult,
  LedgerSummaryReport,
  OpenCashSessionInput,
  OrderListFilters,
  PaginatedResult,
  PaymentListFilters,
  RegisterPaymentInput,
  RegisterPaymentResult,
  TransferBetweenAccountsInput,
  TransferBetweenAccountsResult,
  TrxAccount,
  TrxAuditLog,
  TrxCashSession,
  TrxCategory,
  TrxConfig,
  TrxConfigRecord,
  TrxOrder,
  TrxPayment,
  TrxTransfer,
  VoidPaymentResult,
} from "./domain/types";
import {
  createTrxService,
  type CloseSessionUseCaseInput,
  type CloseSessionUseCaseResult,
  type TrxService,
  type TrxServiceResult,
} from "./server/service";

export interface TrxActionContext {
  orgId?: string;
  actorId?: string;
  mode?: "mock" | "supabase";
}

interface ResolvedTrxContext {
  service: TrxService;
  orgId: string;
  actorId: string;
  mode: "mock" | "supabase";
}

// Singleton en memoria para que el playground de /lab conserve estado entre acciones.
let mockRepoSingleton: TrxRepository | null = null;

function getMockRepository(): TrxRepository {
  if (!mockRepoSingleton) {
    mockRepoSingleton = createMockTrxRepository(MOCK_TRX_ORG_ID);
  }
  return mockRepoSingleton;
}

async function getTrxService(
  ctx?: TrxActionContext
): Promise<ResolvedTrxContext> {
  const requestedMode =
    ctx?.mode ??
    (process.env.TRX_CORE_ADAPTER === "supabase" ? "supabase" : "mock");

  if (requestedMode === "supabase") {
    try {
      const supabase = await createServerSupabase();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      const orgIdFromMeta =
        typeof user?.app_metadata?.org_id === "string"
          ? user.app_metadata.org_id
          : typeof user?.user_metadata?.org_id === "string"
            ? user.user_metadata.org_id
            : undefined;

      const resolvedOrgId = ctx?.orgId ?? orgIdFromMeta;

      if (user && resolvedOrgId) {
        const repo = createSupabaseTrxRepository(supabase);
        return {
          service: createTrxService(repo),
          orgId: resolvedOrgId,
          actorId: ctx?.actorId ?? user.id,
          mode: "supabase",
        };
      }
    } catch {
      // Fallback limpio a mock cuando no hay conexión o contexto de organización activo.
    }
  }

  return {
    service: createTrxService(getMockRepository()),
    orgId: ctx?.orgId ?? MOCK_TRX_ORG_ID,
    actorId: ctx?.actorId ?? MOCK_TRX_ACTOR_ID,
    mode: "mock",
  };
}

// -----------------------------------------------------------------------------
// Utilidad para reiniciar el estado mock en /lab
// -----------------------------------------------------------------------------
export async function resetTrxMockStateAction(): Promise<
  TrxServiceResult<{ reset: true }>
> {
  mockRepoSingleton = createMockTrxRepository(MOCK_TRX_ORG_ID);
  return { ok: true, data: { reset: true } };
}

// -----------------------------------------------------------------------------
// Configuración
// -----------------------------------------------------------------------------
export async function getTrxConfigAction(
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxConfigRecord>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.getConfig(orgId);
}

export async function upsertTrxConfigAction(
  patch: Partial<TrxConfig>,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxConfigRecord>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.upsertConfig(orgId, { ...patch, actorId });
}

// -----------------------------------------------------------------------------
// Cuentas
// -----------------------------------------------------------------------------
export async function listTrxAccountsAction(
  ctx?: TrxActionContext
): Promise<TrxServiceResult<readonly TrxAccount[]>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.listAccounts(orgId);
}

export async function createTrxAccountAction(
  input: Omit<CreateAccountInput, "orgId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxAccount>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.createAccount(orgId, { ...input, actorId });
}

export async function updateTrxAccountAction(
  id: string,
  patch: UpdateAccountPatch,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxAccount>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.updateAccount(orgId, id, { ...patch, actorId });
}

// -----------------------------------------------------------------------------
// Categorías
// -----------------------------------------------------------------------------
export async function listTrxCategoriesAction(
  kind?: CategoryKind,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<readonly TrxCategory[]>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.listCategories(orgId, kind);
}

export async function createTrxCategoryAction(
  input: Omit<CreateCategoryInput, "orgId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxCategory>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.createCategory(orgId, { ...input, actorId });
}

export async function updateTrxCategoryAction(
  id: string,
  patch: UpdateCategoryPatch,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxCategory>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.updateCategory(orgId, id, { ...patch, actorId });
}

// -----------------------------------------------------------------------------
// Sesiones de caja
// -----------------------------------------------------------------------------
export async function openTrxSessionAction(
  input: Omit<OpenCashSessionInput, "orgId" | "actorId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxCashSession>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.openSession(orgId, { ...input, actorId });
}

export async function getCurrentTrxSessionAction(
  accountId: string,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxCashSession | null>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.getCurrentSession(orgId, accountId);
}

export async function getTrxSessionSummaryAction(
  sessionId: string,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<CashSessionSummary>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.getSessionSummary(orgId, sessionId);
}

export async function closeTrxSessionAction(
  input: Omit<CloseSessionUseCaseInput, "actorId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<CloseSessionUseCaseResult>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.closeSession(orgId, { ...input, actorId });
}

export async function listTrxSessionsAction(
  filters?: SessionListFilters,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<readonly TrxCashSession[]>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.listSessions(orgId, filters);
}

// -----------------------------------------------------------------------------
// Órdenes
// -----------------------------------------------------------------------------
export async function createTrxOrderWithPaymentsAction(
  input: Omit<CreateOrderRepositoryInput, "actorId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<CreateOrderResult>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.createOrderWithPayments(orgId, { ...input, actorId });
}

export async function listTrxOrdersAction(
  filters?: Omit<OrderListFilters, "orgId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<PaginatedResult<TrxOrder>>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.listOrders(orgId, filters);
}

export async function getTrxOrderByIdAction(
  id: string,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<OrderDetail>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.getOrderById(orgId, id);
}

export async function updateTrxOrderAction(
  id: string,
  patch: UpdateOrderPatch,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TrxOrder>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.updateOrder(orgId, id, { ...patch, actorId });
}

// -----------------------------------------------------------------------------
// Pagos, anulaciones y reembolsos
// -----------------------------------------------------------------------------
export async function listTrxPaymentsAction(
  filters?: Omit<PaymentListFilters, "orgId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<PaginatedResult<TrxPayment>>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.listPayments(orgId, filters);
}

export async function registerTrxPaymentAction(
  input: Omit<RegisterPaymentInput, "orgId" | "actorId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<RegisterPaymentResult>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.registerPayment(orgId, { ...input, actorId });
}

export async function voidTrxPaymentAction(
  paymentId: string,
  reason: string,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<VoidPaymentResult>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.voidPayment(orgId, paymentId, reason, actorId);
}

export async function refundTrxPaymentAction(
  paymentId: string,
  input: Omit<RefundPaymentInput, "actorId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<RegisterPaymentResult>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.refundPayment(orgId, paymentId, { ...input, actorId });
}

// -----------------------------------------------------------------------------
// Transferencias internas
// -----------------------------------------------------------------------------
export async function transferTrxBetweenAccountsAction(
  input: Omit<TransferBetweenAccountsInput, "orgId" | "actorId">,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<TransferBetweenAccountsResult>> {
  const { service, orgId, actorId } = await getTrxService(ctx);
  return service.transferBetweenAccounts(orgId, { ...input, actorId });
}

export async function listTrxTransfersAction(
  ctx?: TrxActionContext
): Promise<TrxServiceResult<readonly TrxTransfer[]>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.listTransfers(orgId);
}

// -----------------------------------------------------------------------------
// Cuentas por cobrar, reportes y bitácora
// -----------------------------------------------------------------------------
export async function listTrxReceivablesAction(
  ctx?: TrxActionContext
): Promise<TrxServiceResult<readonly TrxOrder[]>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.listReceivables(orgId);
}

export async function getTrxDailyReportAction(
  date: string,
  accountId?: string,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<DailyReportResult>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.getDailyReport(orgId, date, accountId);
}

export async function getTrxSummaryReportAction(
  from: string,
  to: string,
  accountId?: string,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<LedgerSummaryReport>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.getSummaryReport(orgId, from, to, accountId);
}

export async function listTrxAuditLogAction(
  filters?: AuditLogListFilters,
  ctx?: TrxActionContext
): Promise<TrxServiceResult<readonly TrxAuditLog[]>> {
  const { service, orgId } = await getTrxService(ctx);
  return service.listAuditLog(orgId, filters);
}
