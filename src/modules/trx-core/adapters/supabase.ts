// =============================================================================
// MOOPCODE MODULE :: trx-core v1.0.0
// Adaptador real de persistencia en Supabase/PostgreSQL usando las RPCs de
// sql/002_rpc.sql. Recibe el cliente inyectado (sin credenciales hardcodeadas).
// =============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_TRX_CONFIG } from "../config";
import {
  calculateCashArqueo,
  calculateCashSessionSummary,
  roundMoney,
} from "../domain/calculations";
import type {
  AccountType,
  CategoryKind,
  CreateOrderResult,
  JsonObject,
  LedgerSummaryReport,
  OrderPaymentStatus,
  PaginatedResult,
  PaymentDirection,
  PaymentMethod,
  PaymentStatus,
  RegisterPaymentResult,
  SessionStatus,
  TransferBetweenAccountsResult,
  TrxAccount,
  TrxAuditAction,
  TrxAuditEntityType,
  TrxAuditLog,
  TrxCashSession,
  TrxCategory,
  TrxConfigRecord,
  TrxCurrency,
  TrxOrder,
  TrxOrderItem,
  TrxPayment,
  TrxTransfer,
  VoidPaymentResult,
} from "../domain/types";
import type {
  AuditLogListFilters,
  CloseSessionRepositoryInput,
  CreateOrderRepositoryInput,
  DailyReportResult,
  OrderDetail,
  RefundPaymentInput,
  SessionListFilters,
  SessionRuntimeData,
  TrxRepository,
  UpdateAccountPatch,
  UpdateCategoryPatch,
  UpdateOrderPatch,
} from "./repository";

// -----------------------------------------------------------------------------
// Tipos de fila SQL (snake_case) para mapeo estricto sin `any`
// -----------------------------------------------------------------------------
interface TrxConfigRow {
  org_id: string;
  allow_partial_payments: boolean;
  require_open_session: boolean;
  allow_void_after_close: boolean;
  enable_seller_tracking: boolean;
  enable_tax: boolean;
  default_tax_rate: number | string;
  default_currency: TrxCurrency;
  order_code_prefix: string;
  created_at: string;
  updated_at: string;
}

interface TrxAccountRow {
  id: string;
  org_id: string;
  name: string;
  type: AccountType;
  currency: TrxCurrency;
  opening_balance: number | string;
  current_balance: number | string;
  is_active: boolean;
  metadata: JsonObject | null;
  created_at: string;
  updated_at: string;
}

interface TrxCategoryRow {
  id: string;
  org_id: string;
  kind: CategoryKind;
  name: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

interface TrxCashSessionRow {
  id: string;
  org_id: string;
  account_id: string;
  opened_by: string;
  closed_by: string | null;
  status: SessionStatus;
  opening_amount: number | string;
  expected_amount: number | string | null;
  counted_amount: number | string | null;
  difference_amount: number | string | null;
  notes: string | null;
  opened_at: string;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface TrxOrderRow {
  id: string;
  org_id: string;
  code: string;
  customer_name: string | null;
  customer_ref_id: string | null;
  seller_id: string | null;
  category_id: string | null;
  currency: TrxCurrency;
  subtotal: number | string;
  discount_total: number | string;
  tax_total: number | string;
  total_amount: number | string;
  paid_amount: number | string;
  balance_due: number | string;
  payment_status: OrderPaymentStatus;
  due_date: string | null;
  notes: string | null;
  metadata: JsonObject | null;
  idempotency_key: string | null;
  void_reason: string | null;
  voided_at: string | null;
  voided_by: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface TrxOrderItemRow {
  id: string;
  org_id: string;
  order_id: string;
  item_ref_id: string | null;
  description: string;
  quantity: number | string;
  unit_price: number | string;
  discount_amount: number | string;
  tax_rate: number | string;
  tax_amount: number | string;
  line_total: number | string;
  metadata: JsonObject | null;
  created_at: string;
}

interface TrxPaymentRow {
  id: string;
  org_id: string;
  order_id: string | null;
  account_id: string;
  session_id: string | null;
  category_id: string | null;
  reference_payment_id: string | null;
  direction: PaymentDirection;
  method: PaymentMethod;
  amount: number | string;
  currency: TrxCurrency;
  status: PaymentStatus;
  reference_code: string | null;
  notes: string | null;
  void_reason: string | null;
  voided_at: string | null;
  voided_by: string | null;
  idempotency_key: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface TrxTransferRow {
  id: string;
  org_id: string;
  from_account_id: string;
  to_account_id: string;
  from_session_id: string | null;
  to_session_id: string | null;
  amount: number | string;
  currency: TrxCurrency;
  reference_code: string | null;
  notes: string | null;
  idempotency_key: string | null;
  created_by: string | null;
  created_at: string;
}

interface TrxAuditLogRow {
  id: string;
  org_id: string;
  entity_type: TrxAuditEntityType;
  entity_id: string;
  action: TrxAuditAction;
  actor_id: string | null;
  reason: string | null;
  before_data: JsonObject | null;
  after_data: JsonObject | null;
  created_at: string;
}

interface RpcCreateOrderResponse {
  order: TrxOrderRow;
  items: TrxOrderItemRow[];
  payments: TrxPaymentRow[];
  replayed_from_idempotency: boolean;
}

interface RpcRegisterPaymentResponse {
  payment: TrxPaymentRow;
  order: TrxOrderRow | null;
  replayed_from_idempotency: boolean;
}

interface RpcVoidPaymentResponse {
  payment: TrxPaymentRow;
  order: TrxOrderRow | null;
}

interface RpcTransferResponse {
  transfer: TrxTransferRow;
  from_account_balance: number | string;
  to_account_balance: number | string;
  replayed_from_idempotency: boolean;
}

// -----------------------------------------------------------------------------
// Mappers SQL -> Dominio
// -----------------------------------------------------------------------------
function toMoney(value: number | string | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return roundMoney(Number(value));
}

function toNullableMoney(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  return roundMoney(Number(value));
}

function mapConfigRow(row: TrxConfigRow): TrxConfigRecord {
  return {
    orgId: row.org_id,
    allowPartialPayments: row.allow_partial_payments,
    requireOpenSession: row.require_open_session,
    allowVoidAfterClose: row.allow_void_after_close,
    enableSellerTracking: row.enable_seller_tracking,
    enableTax: row.enable_tax,
    defaultTaxRate: toMoney(row.default_tax_rate),
    defaultCurrency: row.default_currency,
    orderCodePrefix: row.order_code_prefix,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAccountRow(row: TrxAccountRow): TrxAccount {
  return {
    id: row.id,
    orgId: row.org_id,
    name: row.name,
    type: row.type,
    currency: row.currency,
    openingBalance: toMoney(row.opening_balance),
    currentBalance: toMoney(row.current_balance),
    isActive: row.is_active,
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCategoryRow(row: TrxCategoryRow): TrxCategory {
  return {
    id: row.id,
    orgId: row.org_id,
    kind: row.kind,
    name: row.name,
    description: row.description,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSessionRow(row: TrxCashSessionRow): TrxCashSession {
  return {
    id: row.id,
    orgId: row.org_id,
    accountId: row.account_id,
    openedBy: row.opened_by,
    closedBy: row.closed_by,
    status: row.status,
    openingAmount: toMoney(row.opening_amount),
    expectedAmount: toNullableMoney(row.expected_amount),
    countedAmount: toNullableMoney(row.counted_amount),
    differenceAmount: toNullableMoney(row.difference_amount),
    notes: row.notes,
    openedAt: row.opened_at,
    closedAt: row.closed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOrderRow(row: TrxOrderRow): TrxOrder {
  return {
    id: row.id,
    orgId: row.org_id,
    code: row.code,
    customerName: row.customer_name,
    customerRefId: row.customer_ref_id,
    sellerId: row.seller_id,
    categoryId: row.category_id,
    currency: row.currency,
    subtotal: toMoney(row.subtotal),
    discountTotal: toMoney(row.discount_total),
    taxTotal: toMoney(row.tax_total),
    totalAmount: toMoney(row.total_amount),
    paidAmount: toMoney(row.paid_amount),
    balanceDue: toMoney(row.balance_due),
    paymentStatus: row.payment_status,
    dueDate: row.due_date,
    notes: row.notes,
    metadata: row.metadata ?? {},
    idempotencyKey: row.idempotency_key,
    voidReason: row.void_reason,
    voidedAt: row.voided_at,
    voidedBy: row.voided_by,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOrderItemRow(row: TrxOrderItemRow): TrxOrderItem {
  return {
    id: row.id,
    orgId: row.org_id,
    orderId: row.order_id,
    itemRefId: row.item_ref_id,
    description: row.description,
    quantity: toMoney(row.quantity),
    unitPrice: toMoney(row.unit_price),
    discountAmount: toMoney(row.discount_amount),
    taxRate: toMoney(row.tax_rate),
    taxAmount: toMoney(row.tax_amount),
    lineTotal: toMoney(row.line_total),
    metadata: row.metadata ?? {},
    createdAt: row.created_at,
  };
}

function mapPaymentRow(row: TrxPaymentRow): TrxPayment {
  return {
    id: row.id,
    orgId: row.org_id,
    orderId: row.order_id,
    accountId: row.account_id,
    sessionId: row.session_id,
    categoryId: row.category_id,
    referencePaymentId: row.reference_payment_id,
    direction: row.direction,
    method: row.method,
    amount: toMoney(row.amount),
    currency: row.currency,
    status: row.status,
    referenceCode: row.reference_code,
    notes: row.notes,
    voidReason: row.void_reason,
    voidedAt: row.voided_at,
    voidedBy: row.voided_by,
    idempotencyKey: row.idempotency_key,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTransferRow(row: TrxTransferRow): TrxTransfer {
  return {
    id: row.id,
    orgId: row.org_id,
    fromAccountId: row.from_account_id,
    toAccountId: row.to_account_id,
    fromSessionId: row.from_session_id,
    toSessionId: row.to_session_id,
    amount: toMoney(row.amount),
    currency: row.currency,
    referenceCode: row.reference_code,
    notes: row.notes,
    idempotencyKey: row.idempotency_key,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function mapAuditRow(row: TrxAuditLogRow): TrxAuditLog {
  return {
    id: row.id,
    orgId: row.org_id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    action: row.action,
    actorId: row.actor_id,
    reason: row.reason,
    beforeData: row.before_data,
    afterData: row.after_data,
    createdAt: row.created_at,
  };
}

function assertNoError(error: { message: string } | null, context: string): void {
  if (error) {
    throw new Error(`[trx-core:${context}] ${error.message}`);
  }
}

export function createSupabaseTrxRepository(
  client: SupabaseClient
): TrxRepository {
  async function insertAudit(params: {
    orgId: string;
    entityType: TrxAuditEntityType;
    entityId: string;
    action: TrxAuditAction;
    actorId?: string | null;
    reason?: string | null;
    beforeData?: JsonObject | null;
    afterData?: JsonObject | null;
  }): Promise<void> {
    await client.from("trx_audit_log").insert({
      org_id: params.orgId,
      entity_type: params.entityType,
      entity_id: params.entityId,
      action: params.action,
      actor_id: params.actorId ?? null,
      reason: params.reason ?? null,
      before_data: params.beforeData ?? null,
      after_data: params.afterData ?? null,
    });
  }

  const repository: TrxRepository = {
    async getConfig(orgId) {
      const { data, error } = await client
        .from("trx_config")
        .select("*")
        .eq("org_id", orgId)
        .maybeSingle();

      assertNoError(error, "getConfig");

      if (!data) {
        const now = new Date().toISOString();
        return {
          orgId,
          ...DEFAULT_TRX_CONFIG,
          createdAt: now,
          updatedAt: now,
        };
      }

      return mapConfigRow(data as unknown as TrxConfigRow);
    },

    async upsertConfig(orgId, patch) {
      const current = await repository.getConfig(orgId);
      const payload = {
        org_id: orgId,
        allow_partial_payments:
          patch.allowPartialPayments ?? current.allowPartialPayments,
        require_open_session:
          patch.requireOpenSession ?? current.requireOpenSession,
        allow_void_after_close:
          patch.allowVoidAfterClose ?? current.allowVoidAfterClose,
        enable_seller_tracking:
          patch.enableSellerTracking ?? current.enableSellerTracking,
        enable_tax: patch.enableTax ?? current.enableTax,
        default_tax_rate:
          patch.defaultTaxRate !== undefined
            ? roundMoney(patch.defaultTaxRate)
            : current.defaultTaxRate,
        default_currency: patch.defaultCurrency ?? current.defaultCurrency,
        order_code_prefix:
          patch.orderCodePrefix !== undefined
            ? patch.orderCodePrefix.trim().toUpperCase()
            : current.orderCodePrefix,
      };

      const { data, error } = await client
        .from("trx_config")
        .upsert(payload, { onConflict: "org_id" })
        .select("*")
        .single();

      assertNoError(error, "upsertConfig");
      const mapped = mapConfigRow(data as unknown as TrxConfigRow);

      await insertAudit({
        orgId,
        entityType: "trx_config",
        entityId: orgId,
        action: "CONFIG_UPDATED",
        actorId: patch.actorId ?? null,
        beforeData: current as unknown as JsonObject,
        afterData: mapped as unknown as JsonObject,
      });

      return mapped;
    },

    async listAccounts(orgId) {
      const { data, error } = await client
        .from("trx_accounts")
        .select("*")
        .eq("org_id", orgId)
        .order("created_at", { ascending: true });

      assertNoError(error, "listAccounts");
      return ((data ?? []) as unknown as TrxAccountRow[]).map(mapAccountRow);
    },

    async createAccount(orgId, input) {
      const config = await repository.getConfig(orgId);
      const openingBalance = roundMoney(input.openingBalance ?? 0);

      const { data, error } = await client
        .from("trx_accounts")
        .insert({
          org_id: orgId,
          name: input.name.trim(),
          type: input.type,
          currency: input.currency ?? config.defaultCurrency,
          opening_balance: openingBalance,
          current_balance: openingBalance,
          is_active: true,
          metadata: input.metadata ?? {},
        })
        .select("*")
        .single();

      assertNoError(error, "createAccount");
      const mapped = mapAccountRow(data as unknown as TrxAccountRow);

      await insertAudit({
        orgId,
        entityType: "trx_accounts",
        entityId: mapped.id,
        action: "ACCOUNT_CREATED",
        actorId: input.actorId ?? null,
        afterData: mapped as unknown as JsonObject,
      });

      return mapped;
    },

    async updateAccount(orgId, id, patch: UpdateAccountPatch) {
      const updates: Record<string, unknown> = {};
      if (patch.name !== undefined) updates.name = patch.name.trim();
      if (patch.type !== undefined) updates.type = patch.type;
      if (patch.currency !== undefined) updates.currency = patch.currency;
      if (patch.isActive !== undefined) updates.is_active = patch.isActive;
      if (patch.metadata !== undefined) updates.metadata = patch.metadata;

      const { data, error } = await client
        .from("trx_accounts")
        .update(updates)
        .eq("org_id", orgId)
        .eq("id", id)
        .select("*")
        .single();

      assertNoError(error, "updateAccount");
      const mapped = mapAccountRow(data as unknown as TrxAccountRow);

      await insertAudit({
        orgId,
        entityType: "trx_accounts",
        entityId: mapped.id,
        action: "ACCOUNT_UPDATED",
        actorId: patch.actorId ?? null,
        afterData: mapped as unknown as JsonObject,
      });

      return mapped;
    },

    async listCategories(orgId, kind?: CategoryKind) {
      let query = client
        .from("trx_categories")
        .select("*")
        .eq("org_id", orgId)
        .order("name", { ascending: true });

      if (kind) {
        query = query.eq("kind", kind);
      }

      const { data, error } = await query;
      assertNoError(error, "listCategories");
      return ((data ?? []) as unknown as TrxCategoryRow[]).map(mapCategoryRow);
    },

    async createCategory(orgId, input) {
      const { data, error } = await client
        .from("trx_categories")
        .insert({
          org_id: orgId,
          kind: input.kind,
          name: input.name.trim(),
          description: input.description?.trim() || null,
          is_active: true,
        })
        .select("*")
        .single();

      assertNoError(error, "createCategory");
      const mapped = mapCategoryRow(data as unknown as TrxCategoryRow);

      await insertAudit({
        orgId,
        entityType: "trx_categories",
        entityId: mapped.id,
        action: "CATEGORY_CREATED",
        actorId: input.actorId ?? null,
        afterData: mapped as unknown as JsonObject,
      });

      return mapped;
    },

    async updateCategory(orgId, id, patch: UpdateCategoryPatch) {
      const updates: Record<string, unknown> = {};
      if (patch.name !== undefined) updates.name = patch.name.trim();
      if (patch.description !== undefined) {
        updates.description = patch.description?.trim() || null;
      }
      if (patch.isActive !== undefined) updates.is_active = patch.isActive;

      const { data, error } = await client
        .from("trx_categories")
        .update(updates)
        .eq("org_id", orgId)
        .eq("id", id)
        .select("*")
        .single();

      assertNoError(error, "updateCategory");
      const mapped = mapCategoryRow(data as unknown as TrxCategoryRow);

      await insertAudit({
        orgId,
        entityType: "trx_categories",
        entityId: mapped.id,
        action: "CATEGORY_UPDATED",
        actorId: patch.actorId ?? null,
        afterData: mapped as unknown as JsonObject,
      });

      return mapped;
    },

    async openSession(orgId, input) {
      const { data, error } = await client
        .from("trx_cash_sessions")
        .insert({
          org_id: orgId,
          account_id: input.accountId,
          opened_by: input.actorId,
          status: "OPEN",
          opening_amount: roundMoney(input.openingAmount),
          notes: input.notes?.trim() || null,
        })
        .select("*")
        .single();

      assertNoError(error, "openSession");
      const mapped = mapSessionRow(data as unknown as TrxCashSessionRow);

      await insertAudit({
        orgId,
        entityType: "trx_cash_sessions",
        entityId: mapped.id,
        action: "SESSION_OPENED",
        actorId: input.actorId,
        afterData: mapped as unknown as JsonObject,
      });

      return mapped;
    },

    async getCurrentSession(orgId, accountId) {
      const { data, error } = await client
        .from("trx_cash_sessions")
        .select("*")
        .eq("org_id", orgId)
        .eq("account_id", accountId)
        .eq("status", "OPEN")
        .maybeSingle();

      assertNoError(error, "getCurrentSession");
      return data ? mapSessionRow(data as unknown as TrxCashSessionRow) : null;
    },

    async getSessionById(orgId, sessionId) {
      const { data, error } = await client
        .from("trx_cash_sessions")
        .select("*")
        .eq("org_id", orgId)
        .eq("id", sessionId)
        .maybeSingle();

      assertNoError(error, "getSessionById");
      return data ? mapSessionRow(data as unknown as TrxCashSessionRow) : null;
    },

    async getSessionMovements(orgId, sessionId): Promise<SessionRuntimeData | null> {
      const session = await repository.getSessionById(orgId, sessionId);
      if (!session) return null;

      const [paymentsRes, transfersInRes, transfersOutRes] = await Promise.all([
        client
          .from("trx_payments")
          .select("*")
          .eq("org_id", orgId)
          .eq("session_id", sessionId)
          .order("created_at", { ascending: false }),
        client
          .from("trx_transfers")
          .select("*")
          .eq("org_id", orgId)
          .eq("to_session_id", sessionId),
        client
          .from("trx_transfers")
          .select("*")
          .eq("org_id", orgId)
          .eq("from_session_id", sessionId),
      ]);

      assertNoError(paymentsRes.error, "getSessionMovements:payments");
      assertNoError(transfersInRes.error, "getSessionMovements:transfersIn");
      assertNoError(transfersOutRes.error, "getSessionMovements:transfersOut");

      return {
        session,
        payments: ((paymentsRes.data ?? []) as unknown as TrxPaymentRow[]).map(
          mapPaymentRow
        ),
        transfersIn: (
          (transfersInRes.data ?? []) as unknown as TrxTransferRow[]
        ).map(mapTransferRow),
        transfersOut: (
          (transfersOutRes.data ?? []) as unknown as TrxTransferRow[]
        ).map(mapTransferRow),
      };
    },

    async closeSession(orgId, input: CloseSessionRepositoryInput) {
      const runtime = await repository.getSessionMovements(
        orgId,
        input.sessionId
      );
      if (!runtime) {
        throw new Error(`Sesión de caja no encontrada: ${input.sessionId}`);
      }
      if (runtime.session.status === "CLOSED") {
        throw new Error("La sesión de caja ya se encuentra cerrada.");
      }

      const summary = calculateCashSessionSummary(
        runtime.session.openingAmount,
        runtime.payments,
        runtime.transfersIn,
        runtime.transfersOut
      );
      const arqueo = calculateCashArqueo(
        input.expectedAmount ?? summary.expectedBalance,
        input.countedAmount
      );

      const now = new Date().toISOString();
      const { data, error } = await client
        .from("trx_cash_sessions")
        .update({
          status: "CLOSED",
          closed_by: input.actorId,
          closed_at: now,
          expected_amount: arqueo.expectedBalance,
          counted_amount: arqueo.actualBalance,
          difference_amount: arqueo.difference,
          notes: input.notes?.trim() || runtime.session.notes,
        })
        .eq("org_id", orgId)
        .eq("id", input.sessionId)
        .eq("status", "OPEN")
        .select("*")
        .single();

      assertNoError(error, "closeSession");
      const mapped = mapSessionRow(data as unknown as TrxCashSessionRow);

      await insertAudit({
        orgId,
        entityType: "trx_cash_sessions",
        entityId: mapped.id,
        action: "SESSION_CLOSED",
        actorId: input.actorId,
        beforeData: runtime.session as unknown as JsonObject,
        afterData: mapped as unknown as JsonObject,
      });

      return mapped;
    },

    async listSessions(orgId, filters?: SessionListFilters) {
      let query = client
        .from("trx_cash_sessions")
        .select("*")
        .eq("org_id", orgId)
        .order("opened_at", { ascending: false });

      if (filters?.accountId) {
        query = query.eq("account_id", filters.accountId);
      }
      if (filters?.status) {
        query = query.eq("status", filters.status);
      }
      if (filters?.dateFrom) {
        query = query.gte("opened_at", filters.dateFrom);
      }
      if (filters?.dateTo) {
        query = query.lte("opened_at", `${filters.dateTo}T23:59:59.999Z`);
      }
      if (filters?.limit !== undefined) {
        const offset = filters.offset ?? 0;
        query = query.range(offset, offset + filters.limit - 1);
      }

      const { data, error } = await query;
      assertNoError(error, "listSessions");
      return ((data ?? []) as unknown as TrxCashSessionRow[]).map(mapSessionRow);
    },

    async createOrderWithPayments(
      orgId,
      input: CreateOrderRepositoryInput
    ): Promise<CreateOrderResult> {
      const itemsPayload = input.items.map((item) => ({
        item_ref_id: item.itemRefId ?? null,
        description: item.description.trim(),
        quantity: roundMoney(item.quantity),
        unit_price: roundMoney(item.unitPrice),
        discount_amount: roundMoney(item.discountAmount ?? 0),
        tax_rate: item.taxRate !== undefined ? roundMoney(item.taxRate) : null,
        metadata: item.metadata ?? {},
      }));

      const paymentsPayload = (input.initialPayments ?? []).map((payment) => ({
        account_id: payment.accountId,
        session_id: payment.sessionId ?? input.sessionId ?? null,
        method: payment.method,
        amount: roundMoney(payment.amount),
        reference_code: payment.referenceCode?.trim() || null,
        notes: payment.notes?.trim() || null,
        idempotency_key: payment.idempotencyKey?.trim() || null,
      }));

      const { data, error } = await client.rpc("trx_create_order_with_payments", {
        p_org_id: orgId,
        p_actor_id: input.actorId,
        p_idempotency_key: input.idempotencyKey.trim(),
        p_items: itemsPayload,
        p_initial_payments: paymentsPayload,
        p_customer_name: input.customerName?.trim() || null,
        p_customer_ref_id: input.customerRefId ?? null,
        p_seller_id: input.sellerId ?? null,
        p_category_id: input.categoryId ?? null,
        p_currency: input.currency ?? null,
        p_due_date: input.dueDate ?? null,
        p_notes: input.notes?.trim() || null,
        p_metadata: input.metadata ?? {},
      });

      assertNoError(error, "createOrderWithPayments");
      const rpc = data as unknown as RpcCreateOrderResponse;

      return {
        order: mapOrderRow(rpc.order),
        items: (rpc.items ?? []).map(mapOrderItemRow),
        payments: (rpc.payments ?? []).map(mapPaymentRow),
        replayedFromIdempotency: Boolean(rpc.replayed_from_idempotency),
      };
    },

    async listOrders(orgId, filters): Promise<PaginatedResult<TrxOrder>> {
      const limit = filters?.limit ?? 50;
      const offset = filters?.offset ?? 0;

      let query = client
        .from("trx_orders")
        .select("*", { count: "exact" })
        .eq("org_id", orgId)
        .order("created_at", { ascending: false });

      if (filters?.paymentStatus && filters.paymentStatus.length > 0) {
        query = query.in("payment_status", [...filters.paymentStatus]);
      }
      if (filters?.sellerId) {
        query = query.eq("seller_id", filters.sellerId);
      }
      if (filters?.customerRefId) {
        query = query.eq("customer_ref_id", filters.customerRefId);
      }
      if (filters?.dateFrom) {
        query = query.gte("created_at", filters.dateFrom);
      }
      if (filters?.dateTo) {
        query = query.lte("created_at", `${filters.dateTo}T23:59:59.999Z`);
      }
      if (filters?.search && filters.search.trim().length > 0) {
        const term = filters.search.trim().replace(/,/g, "");
        query = query.or(
          `code.ilike.%${term}%,customer_name.ilike.%${term}%,notes.ilike.%${term}%`
        );
      }

      const { data, count, error } = await query.range(
        offset,
        offset + limit - 1
      );
      assertNoError(error, "listOrders");

      return {
        items: ((data ?? []) as unknown as TrxOrderRow[]).map(mapOrderRow),
        total: count ?? 0,
        limit,
        offset,
      };
    },

    async getOrderById(orgId, id): Promise<OrderDetail | null> {
      const { data: orderData, error: orderError } = await client
        .from("trx_orders")
        .select("*")
        .eq("org_id", orgId)
        .eq("id", id)
        .maybeSingle();

      assertNoError(orderError, "getOrderById:order");
      if (!orderData) return null;

      const [itemsRes, paymentsRes] = await Promise.all([
        client
          .from("trx_order_items")
          .select("*")
          .eq("org_id", orgId)
          .eq("order_id", id)
          .order("created_at", { ascending: true }),
        client
          .from("trx_payments")
          .select("*")
          .eq("org_id", orgId)
          .eq("order_id", id)
          .order("created_at", { ascending: false }),
      ]);

      assertNoError(itemsRes.error, "getOrderById:items");
      assertNoError(paymentsRes.error, "getOrderById:payments");

      return {
        order: mapOrderRow(orderData as unknown as TrxOrderRow),
        items: ((itemsRes.data ?? []) as unknown as TrxOrderItemRow[]).map(
          mapOrderItemRow
        ),
        payments: ((paymentsRes.data ?? []) as unknown as TrxPaymentRow[]).map(
          mapPaymentRow
        ),
      };
    },

    async updateOrder(orgId, id, patch: UpdateOrderPatch) {
      const updates: Record<string, unknown> = {};
      if (patch.customerName !== undefined) {
        updates.customer_name = patch.customerName?.trim() || null;
      }
      if (patch.customerRefId !== undefined) {
        updates.customer_ref_id = patch.customerRefId;
      }
      if (patch.sellerId !== undefined) updates.seller_id = patch.sellerId;
      if (patch.categoryId !== undefined) updates.category_id = patch.categoryId;
      if (patch.dueDate !== undefined) updates.due_date = patch.dueDate;
      if (patch.notes !== undefined) updates.notes = patch.notes?.trim() || null;
      if (patch.metadata !== undefined) updates.metadata = patch.metadata;

      const { data, error } = await client
        .from("trx_orders")
        .update(updates)
        .eq("org_id", orgId)
        .eq("id", id)
        .select("*")
        .single();

      assertNoError(error, "updateOrder");
      const mapped = mapOrderRow(data as unknown as TrxOrderRow);

      await insertAudit({
        orgId,
        entityType: "trx_orders",
        entityId: mapped.id,
        action: "ORDER_UPDATED",
        actorId: patch.actorId ?? null,
        afterData: mapped as unknown as JsonObject,
      });

      return mapped;
    },

    async getPaymentById(orgId, paymentId) {
      const { data, error } = await client
        .from("trx_payments")
        .select("*")
        .eq("org_id", orgId)
        .eq("id", paymentId)
        .maybeSingle();

      assertNoError(error, "getPaymentById");
      return data ? mapPaymentRow(data as unknown as TrxPaymentRow) : null;
    },

    async listPayments(orgId, filters): Promise<PaginatedResult<TrxPayment>> {
      const limit = filters?.limit ?? 50;
      const offset = filters?.offset ?? 0;

      let query = client
        .from("trx_payments")
        .select("*", { count: "exact" })
        .eq("org_id", orgId)
        .order("created_at", { ascending: false });

      if (filters?.orderId) query = query.eq("order_id", filters.orderId);
      if (filters?.accountId) query = query.eq("account_id", filters.accountId);
      if (filters?.sessionId) query = query.eq("session_id", filters.sessionId);
      if (filters?.categoryId) query = query.eq("category_id", filters.categoryId);
      if (filters?.direction) query = query.eq("direction", filters.direction);
      if (filters?.method) query = query.eq("method", filters.method);
      if (filters?.status) query = query.eq("status", filters.status);
      if (filters?.dateFrom) query = query.gte("created_at", filters.dateFrom);
      if (filters?.dateTo) {
        query = query.lte("created_at", `${filters.dateTo}T23:59:59.999Z`);
      }

      const { data, count, error } = await query.range(
        offset,
        offset + limit - 1
      );
      assertNoError(error, "listPayments");

      return {
        items: ((data ?? []) as unknown as TrxPaymentRow[]).map(mapPaymentRow),
        total: count ?? 0,
        limit,
        offset,
      };
    },

    async registerPayment(orgId, input): Promise<RegisterPaymentResult> {
      const { data, error } = await client.rpc("trx_register_payment", {
        p_org_id: orgId,
        p_account_id: input.accountId,
        p_direction: input.direction,
        p_method: input.method,
        p_amount: roundMoney(input.amount),
        p_actor_id: input.actorId,
        p_idempotency_key: input.idempotencyKey.trim(),
        p_order_id: input.orderId ?? null,
        p_session_id: input.sessionId ?? null,
        p_category_id: input.categoryId ?? null,
        p_reference_payment_id: input.referencePaymentId ?? null,
        p_currency: input.currency ?? null,
        p_reference_code: input.referenceCode?.trim() || null,
        p_notes: input.notes?.trim() || null,
      });

      assertNoError(error, "registerPayment");
      const rpc = data as unknown as RpcRegisterPaymentResponse;

      return {
        payment: mapPaymentRow(rpc.payment),
        order: rpc.order ? mapOrderRow(rpc.order) : null,
        replayedFromIdempotency: Boolean(rpc.replayed_from_idempotency),
      };
    },

    async voidPayment(
      _orgId,
      paymentId,
      reason,
      actorId
    ): Promise<VoidPaymentResult> {
      const { data, error } = await client.rpc("trx_void_payment", {
        p_payment_id: paymentId,
        p_reason: reason.trim(),
        p_actor_id: actorId,
      });

      assertNoError(error, "voidPayment");
      const rpc = data as unknown as RpcVoidPaymentResponse;

      return {
        payment: mapPaymentRow(rpc.payment),
        order: rpc.order ? mapOrderRow(rpc.order) : null,
      };
    },

    async refundPayment(
      orgId,
      paymentId,
      input: RefundPaymentInput
    ): Promise<RegisterPaymentResult> {
      const original = await repository.getPaymentById(orgId, paymentId);
      if (!original) {
        throw new Error(`Pago original no encontrado: ${paymentId}`);
      }
      if (original.status === "VOIDED") {
        throw new Error("No se puede reembolsar un pago anulado.");
      }

      return repository.registerPayment(orgId, {
        orderId: original.orderId,
        accountId: input.accountId ?? original.accountId,
        sessionId: input.sessionId ?? null,
        categoryId: original.categoryId,
        referencePaymentId: original.id,
        direction: "OUT",
        method: input.method ?? original.method,
        amount: input.amount,
        currency: original.currency,
        referenceCode: input.referenceCode ?? null,
        notes:
          input.notes ??
          `Reembolso de pago ${original.referenceCode ?? original.id}`,
        idempotencyKey: input.idempotencyKey,
        actorId: input.actorId,
      });
    },

    async transferBetweenAccounts(
      orgId,
      input
    ): Promise<TransferBetweenAccountsResult> {
      const { data, error } = await client.rpc("trx_transfer_between_accounts", {
        p_org_id: orgId,
        p_from_account_id: input.fromAccountId,
        p_to_account_id: input.toAccountId,
        p_amount: roundMoney(input.amount),
        p_actor_id: input.actorId,
        p_idempotency_key: input.idempotencyKey.trim(),
        p_from_session_id: input.fromSessionId ?? null,
        p_to_session_id: input.toSessionId ?? null,
        p_currency: input.currency ?? null,
        p_reference_code: input.referenceCode?.trim() || null,
        p_notes: input.notes?.trim() || null,
      });

      assertNoError(error, "transferBetweenAccounts");
      const rpc = data as unknown as RpcTransferResponse;

      return {
        transfer: mapTransferRow(rpc.transfer),
        fromAccountBalance: toMoney(rpc.from_account_balance),
        toAccountBalance: toMoney(rpc.to_account_balance),
        replayedFromIdempotency: Boolean(rpc.replayed_from_idempotency),
      };
    },

    async listTransfers(orgId) {
      const { data, error } = await client
        .from("trx_transfers")
        .select("*")
        .eq("org_id", orgId)
        .order("created_at", { ascending: false });

      assertNoError(error, "listTransfers");
      return ((data ?? []) as unknown as TrxTransferRow[]).map(mapTransferRow);
    },

    async listReceivables(orgId) {
      const { data, error } = await client
        .from("trx_orders")
        .select("*")
        .eq("org_id", orgId)
        .in("payment_status", ["PENDING", "PARTIAL"])
        .gt("balance_due", 0)
        .order("due_date", { ascending: true, nullsFirst: false });

      assertNoError(error, "listReceivables");
      return ((data ?? []) as unknown as TrxOrderRow[]).map(mapOrderRow);
    },

    async getDailyReport(orgId, date, accountId): Promise<DailyReportResult> {
      const config = await repository.getConfig(orgId);
      const dayKey = date.slice(0, 10);
      const startIso = `${dayKey}T00:00:00.000Z`;
      const endIso = `${dayKey}T23:59:59.999Z`;

      let paymentsQuery = client
        .from("trx_payments")
        .select("*")
        .eq("org_id", orgId)
        .gte("created_at", startIso)
        .lte("created_at", endIso)
        .order("created_at", { ascending: false });

      if (accountId) {
        paymentsQuery = paymentsQuery.eq("account_id", accountId);
      }

      let transfersInQuery = client
        .from("trx_transfers")
        .select("*")
        .eq("org_id", orgId)
        .gte("created_at", startIso)
        .lte("created_at", endIso);

      let transfersOutQuery = client
        .from("trx_transfers")
        .select("*")
        .eq("org_id", orgId)
        .gte("created_at", startIso)
        .lte("created_at", endIso);

      if (accountId) {
        transfersInQuery = transfersInQuery.eq("to_account_id", accountId);
        transfersOutQuery = transfersOutQuery.eq("from_account_id", accountId);
      }

      const ordersCountQuery = client
        .from("trx_orders")
        .select("id", { count: "exact", head: true })
        .eq("org_id", orgId)
        .gte("created_at", startIso)
        .lte("created_at", endIso);

      const [paymentsRes, tInRes, tOutRes, ordersCountRes] = await Promise.all([
        paymentsQuery,
        transfersInQuery,
        transfersOutQuery,
        ordersCountQuery,
      ]);

      assertNoError(paymentsRes.error, "getDailyReport:payments");
      assertNoError(tInRes.error, "getDailyReport:transfersIn");
      assertNoError(tOutRes.error, "getDailyReport:transfersOut");
      assertNoError(ordersCountRes.error, "getDailyReport:ordersCount");

      const payments = (
        (paymentsRes.data ?? []) as unknown as TrxPaymentRow[]
      ).map(mapPaymentRow);
      const transfersIn = (
        (tInRes.data ?? []) as unknown as TrxTransferRow[]
      ).map(mapTransferRow);
      const transfersOut = (
        (tOutRes.data ?? []) as unknown as TrxTransferRow[]
      ).map(mapTransferRow);

      const calc = calculateCashSessionSummary(
        0,
        payments,
        transfersIn,
        transfersOut
      );

      return {
        orgId,
        date: dayKey,
        accountId: accountId ?? null,
        currency: config.defaultCurrency,
        totalIncome: calc.totalIn,
        totalExpense: calc.totalOut,
        netCashFlow: calc.netOperations,
        transfersIn: calc.transfersIn,
        transfersOut: calc.transfersOut,
        ordersCount: ordersCountRes.count ?? 0,
        paymentsCount: payments.filter((p) => p.status === "POSTED").length,
        byMethod: calc.byMethod,
        payments,
      };
    },

    async getSummaryReport(
      orgId,
      from,
      to,
      accountId
    ): Promise<LedgerSummaryReport> {
      const config = await repository.getConfig(orgId);
      const fromKey = from.slice(0, 10);
      const toKey = to.slice(0, 10);
      const startIso = `${fromKey}T00:00:00.000Z`;
      const endIso = `${toKey}T23:59:59.999Z`;

      let paymentsQuery = client
        .from("trx_payments")
        .select("*")
        .eq("org_id", orgId)
        .gte("created_at", startIso)
        .lte("created_at", endIso);

      if (accountId) {
        paymentsQuery = paymentsQuery.eq("account_id", accountId);
      }

      let accountsQuery = client
        .from("trx_accounts")
        .select("*")
        .eq("org_id", orgId);
      if (accountId) {
        accountsQuery = accountsQuery.eq("id", accountId);
      }

      const [paymentsRes, receivables, accountsRes] = await Promise.all([
        paymentsQuery,
        repository.listReceivables(orgId),
        accountsQuery,
      ]);

      assertNoError(paymentsRes.error, "getSummaryReport:payments");
      assertNoError(accountsRes.error, "getSummaryReport:accounts");

      const payments = (
        (paymentsRes.data ?? []) as unknown as TrxPaymentRow[]
      ).map(mapPaymentRow);
      const accounts = (
        (accountsRes.data ?? []) as unknown as TrxAccountRow[]
      ).map(mapAccountRow);

      const calc = calculateCashSessionSummary(0, payments, [], []);
      const totalReceivable = receivables.reduce(
        (acc, o) => roundMoney(acc + o.balanceDue),
        0
      );

      return {
        orgId,
        dateFrom: fromKey,
        dateTo: toKey,
        currency: config.defaultCurrency,
        totalIncome: calc.totalIn,
        totalExpense: calc.totalOut,
        netCashFlow: calc.netOperations,
        totalReceivable,
        byMethod: calc.byMethod,
        byAccount: accounts.map((a) => ({
          accountId: a.id,
          accountName: a.name,
          type: a.type,
          currentBalance: a.currentBalance,
        })),
      };
    },

    async listAuditLog(orgId, filters?: AuditLogListFilters) {
      let query = client
        .from("trx_audit_log")
        .select("*")
        .eq("org_id", orgId)
        .order("created_at", { ascending: false });

      if (filters?.entityType) {
        query = query.eq("entity_type", filters.entityType);
      }
      if (filters?.entityId) {
        query = query.eq("entity_id", filters.entityId);
      }
      if (filters?.action) {
        query = query.eq("action", filters.action);
      }
      if (filters?.actorId) {
        query = query.eq("actor_id", filters.actorId);
      }
      if (filters?.dateFrom) {
        query = query.gte("created_at", filters.dateFrom);
      }
      if (filters?.dateTo) {
        query = query.lte("created_at", `${filters.dateTo}T23:59:59.999Z`);
      }

      const limit = filters?.limit ?? 100;
      const offset = filters?.offset ?? 0;
      const { data, error } = await query.range(offset, offset + limit - 1);
      assertNoError(error, "listAuditLog");

      return ((data ?? []) as unknown as TrxAuditLogRow[]).map(mapAuditRow);
    },
  };

  return repository;
}
