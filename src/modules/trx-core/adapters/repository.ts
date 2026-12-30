// =============================================================================
// MOOPCODE MODULE :: trx-core v1.0.0
// Puerto de persistencia común (`TrxRepository`) desacoplado de motor SQL.
// =============================================================================

import type { OrderTotalsResult } from "../domain/calculations";
import type {
  AccountType,
  CategoryKind,
  CreateAccountInput,
  CreateCategoryInput,
  CreateOrderInput,
  CreateOrderResult,
  JsonObject,
  LedgerSummaryReport,
  OpenCashSessionInput,
  OrderListFilters,
  PaginatedResult,
  PaymentListFilters,
  PaymentMethod,
  RegisterPaymentInput,
  RegisterPaymentResult,
  SessionStatus,
  TransferBetweenAccountsInput,
  TransferBetweenAccountsResult,
  TrxAccount,
  TrxAuditAction,
  TrxAuditEntityType,
  TrxAuditLog,
  TrxCashSession,
  TrxCategory,
  TrxConfig,
  TrxConfigRecord,
  TrxCurrency,
  TrxOrder,
  TrxOrderItem,
  TrxPayment,
  TrxTransfer,
  VoidPaymentResult,
} from "../domain/types";

export interface UpdateAccountPatch {
  name?: string;
  type?: AccountType;
  currency?: TrxCurrency;
  isActive?: boolean;
  metadata?: JsonObject;
  actorId?: string;
}

export interface UpdateCategoryPatch {
  name?: string;
  description?: string | null;
  isActive?: boolean;
  actorId?: string;
}

export interface UpdateOrderPatch {
  customerName?: string | null;
  customerRefId?: string | null;
  sellerId?: string | null;
  categoryId?: string | null;
  dueDate?: string | null;
  notes?: string | null;
  metadata?: JsonObject;
  actorId?: string;
}

export interface SessionListFilters {
  accountId?: string;
  status?: SessionStatus;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

export interface AuditLogListFilters {
  entityType?: TrxAuditEntityType;
  entityId?: string;
  action?: TrxAuditAction;
  actorId?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

export interface OrderDetail {
  order: TrxOrder;
  items: readonly TrxOrderItem[];
  payments: readonly TrxPayment[];
}

export interface CreateOrderRepositoryInput extends Omit<CreateOrderInput, "orgId"> {
  globalDiscount?: number;
  sessionId?: string | null;
}

export interface CloseSessionRepositoryInput {
  sessionId: string;
  countedAmount: number;
  expectedAmount?: number;
  differenceAmount?: number;
  notes?: string | null;
  actorId: string;
}

export interface RefundPaymentInput {
  accountId?: string;
  sessionId?: string | null;
  method?: PaymentMethod;
  amount: number;
  referenceCode?: string | null;
  notes?: string | null;
  idempotencyKey: string;
  actorId: string;
}

export interface SessionRuntimeData {
  session: TrxCashSession;
  payments: readonly TrxPayment[];
  transfersIn: readonly TrxTransfer[];
  transfersOut: readonly TrxTransfer[];
}

export interface DailyReportResult {
  orgId: string;
  date: string;
  accountId: string | null;
  currency: TrxCurrency;
  totalIncome: number;
  totalExpense: number;
  netCashFlow: number;
  transfersIn: number;
  transfersOut: number;
  ordersCount: number;
  paymentsCount: number;
  byMethod: Readonly<Record<PaymentMethod, number>>;
  payments: readonly TrxPayment[];
}

export interface TrxRepository {
  // Configuración
  getConfig(orgId: string): Promise<TrxConfigRecord>;
  upsertConfig(
    orgId: string,
    patch: Partial<TrxConfig> & { actorId?: string }
  ): Promise<TrxConfigRecord>;

  // Cuentas
  listAccounts(orgId: string): Promise<readonly TrxAccount[]>;
  createAccount(
    orgId: string,
    input: Omit<CreateAccountInput, "orgId"> & { actorId?: string }
  ): Promise<TrxAccount>;
  updateAccount(
    orgId: string,
    id: string,
    patch: UpdateAccountPatch
  ): Promise<TrxAccount>;

  // Categorías
  listCategories(
    orgId: string,
    kind?: CategoryKind
  ): Promise<readonly TrxCategory[]>;
  createCategory(
    orgId: string,
    input: Omit<CreateCategoryInput, "orgId"> & { actorId?: string }
  ): Promise<TrxCategory>;
  updateCategory(
    orgId: string,
    id: string,
    patch: UpdateCategoryPatch
  ): Promise<TrxCategory>;

  // Sesiones de caja
  openSession(
    orgId: string,
    input: Omit<OpenCashSessionInput, "orgId">
  ): Promise<TrxCashSession>;
  getCurrentSession(
    orgId: string,
    accountId: string
  ): Promise<TrxCashSession | null>;
  getSessionById(
    orgId: string,
    sessionId: string
  ): Promise<TrxCashSession | null>;
  getSessionMovements(
    orgId: string,
    sessionId: string
  ): Promise<SessionRuntimeData | null>;
  closeSession(
    orgId: string,
    input: CloseSessionRepositoryInput
  ): Promise<TrxCashSession>;
  listSessions(
    orgId: string,
    filters?: SessionListFilters
  ): Promise<readonly TrxCashSession[]>;

  // Órdenes
  createOrderWithPayments(
    orgId: string,
    input: CreateOrderRepositoryInput,
    totals: OrderTotalsResult
  ): Promise<CreateOrderResult>;
  listOrders(
    orgId: string,
    filters?: Omit<OrderListFilters, "orgId">
  ): Promise<PaginatedResult<TrxOrder>>;
  getOrderById(orgId: string, id: string): Promise<OrderDetail | null>;
  updateOrder(
    orgId: string,
    id: string,
    patch: UpdateOrderPatch
  ): Promise<TrxOrder>;

  // Pagos, anulaciones y reembolsos
  getPaymentById(orgId: string, paymentId: string): Promise<TrxPayment | null>;
  listPayments(
    orgId: string,
    filters?: Omit<PaymentListFilters, "orgId">
  ): Promise<PaginatedResult<TrxPayment>>;
  registerPayment(
    orgId: string,
    input: Omit<RegisterPaymentInput, "orgId">
  ): Promise<RegisterPaymentResult>;
  voidPayment(
    orgId: string,
    paymentId: string,
    reason: string,
    actorId: string
  ): Promise<VoidPaymentResult>;
  refundPayment(
    orgId: string,
    paymentId: string,
    input: RefundPaymentInput
  ): Promise<RegisterPaymentResult>;

  // Transferencias internas
  transferBetweenAccounts(
    orgId: string,
    input: Omit<TransferBetweenAccountsInput, "orgId">
  ): Promise<TransferBetweenAccountsResult>;
  listTransfers(orgId: string): Promise<readonly TrxTransfer[]>;

  // Cuentas por cobrar y reportes
  listReceivables(orgId: string): Promise<readonly TrxOrder[]>;
  getDailyReport(
    orgId: string,
    date: string,
    accountId?: string
  ): Promise<DailyReportResult>;
  getSummaryReport(
    orgId: string,
    from: string,
    to: string,
    accountId?: string
  ): Promise<LedgerSummaryReport>;

  // Auditoría inmutable
  listAuditLog(
    orgId: string,
    filters?: AuditLogListFilters
  ): Promise<readonly TrxAuditLog[]>;
}
