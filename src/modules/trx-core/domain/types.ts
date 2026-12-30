// =============================================================================
// MOOPCODE MODULE :: trx-core v1.0.0
// Contratos de dominio y DTOs estrictos (sin `any`, agnósticos a motor SQL).
// Los importes monetarios corresponden a columnas NUMERIC(14,2) en PostgreSQL.
// =============================================================================

export type AccountType = "CASH" | "BANK" | "QR" | "WALLET";

export type CategoryKind = "INCOME" | "EXPENSE";

export type SessionStatus = "OPEN" | "CLOSED";

export type OrderPaymentStatus = "PENDING" | "PARTIAL" | "PAID" | "VOIDED";

export type PaymentDirection = "IN" | "OUT";

export type PaymentMethod = "CASH" | "QR" | "TRANSFER" | "CARD";

export type PaymentStatus = "POSTED" | "VOIDED";

export type TrxCurrency =
  | "BOB"
  | "USD"
  | "PEN"
  | "CLP"
  | "ARS"
  | "MXN"
  | "COP"
  | "EUR";

export type TrxAuditAction =
  | "CONFIG_UPDATED"
  | "ACCOUNT_CREATED"
  | "ACCOUNT_UPDATED"
  | "CATEGORY_CREATED"
  | "CATEGORY_UPDATED"
  | "SESSION_OPENED"
  | "SESSION_CLOSED"
  | "ORDER_CREATED"
  | "ORDER_UPDATED"
  | "ORDER_VOIDED"
  | "PAYMENT_CREATED"
  | "PAYMENT_VOIDED"
  | "TRANSFER_CREATED";

export type TrxAuditEntityType =
  | "trx_config"
  | "trx_accounts"
  | "trx_categories"
  | "trx_cash_sessions"
  | "trx_orders"
  | "trx_payments"
  | "trx_transfers";

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue =
  | JsonPrimitive
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };
export type JsonObject = { readonly [key: string]: JsonValue };

// -----------------------------------------------------------------------------
// Configuración adaptable del módulo
// -----------------------------------------------------------------------------
export interface TrxConfig {
  allowPartialPayments: boolean;
  requireOpenSession: boolean;
  allowVoidAfterClose: boolean;
  enableSellerTracking: boolean;
  enableTax: boolean;
  defaultTaxRate: number;
  defaultCurrency: TrxCurrency;
  orderCodePrefix: string;
}

export interface TrxConfigRecord extends TrxConfig {
  orgId: string;
  createdAt: string;
  updatedAt: string;
}

// -----------------------------------------------------------------------------
// Entidades principales (sincronizadas 1:1 con sql/001_schema.sql)
// -----------------------------------------------------------------------------
export interface TrxAccount {
  id: string;
  orgId: string;
  name: string;
  type: AccountType;
  currency: TrxCurrency;
  openingBalance: number;
  currentBalance: number;
  isActive: boolean;
  metadata: JsonObject;
  createdAt: string;
  updatedAt: string;
}

export interface TrxCategory {
  id: string;
  orgId: string;
  kind: CategoryKind;
  name: string;
  description: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TrxCashSession {
  id: string;
  orgId: string;
  accountId: string;
  openedBy: string;
  closedBy: string | null;
  status: SessionStatus;
  openingAmount: number;
  expectedAmount: number | null;
  countedAmount: number | null;
  differenceAmount: number | null;
  notes: string | null;
  openedAt: string;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrxOrder {
  id: string;
  orgId: string;
  code: string;
  customerName: string | null;
  customerRefId: string | null;
  sellerId: string | null;
  categoryId: string | null;
  currency: TrxCurrency;
  subtotal: number;
  discountTotal: number;
  taxTotal: number;
  totalAmount: number;
  paidAmount: number;
  balanceDue: number;
  paymentStatus: OrderPaymentStatus;
  dueDate: string | null;
  notes: string | null;
  metadata: JsonObject;
  idempotencyKey: string | null;
  voidReason: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrxOrderItem {
  id: string;
  orgId: string;
  orderId: string;
  itemRefId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
  taxRate: number;
  taxAmount: number;
  lineTotal: number;
  metadata: JsonObject;
  createdAt: string;
}

export interface TrxPayment {
  id: string;
  orgId: string;
  orderId: string | null;
  accountId: string;
  sessionId: string | null;
  categoryId: string | null;
  referencePaymentId: string | null;
  direction: PaymentDirection;
  method: PaymentMethod;
  amount: number;
  currency: TrxCurrency;
  status: PaymentStatus;
  referenceCode: string | null;
  notes: string | null;
  voidReason: string | null;
  voidedAt: string | null;
  voidedBy: string | null;
  idempotencyKey: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrxTransfer {
  id: string;
  orgId: string;
  fromAccountId: string;
  toAccountId: string;
  fromSessionId: string | null;
  toSessionId: string | null;
  amount: number;
  currency: TrxCurrency;
  referenceCode: string | null;
  notes: string | null;
  idempotencyKey: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface TrxAuditLog {
  id: string;
  orgId: string;
  entityType: TrxAuditEntityType;
  entityId: string;
  action: TrxAuditAction;
  actorId: string | null;
  reason: string | null;
  beforeData: JsonObject | null;
  afterData: JsonObject | null;
  createdAt: string;
}

// -----------------------------------------------------------------------------
// DTOs de entrada (Commands)
// -----------------------------------------------------------------------------
export interface CreateOrderItemInput {
  itemRefId?: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  discountAmount?: number;
  taxRate?: number;
  metadata?: JsonObject;
}

export interface InitialPaymentInput {
  accountId: string;
  sessionId?: string | null;
  method: PaymentMethod;
  amount: number;
  referenceCode?: string | null;
  notes?: string | null;
  idempotencyKey?: string;
}

export interface CreateOrderInput {
  orgId: string;
  customerName?: string | null;
  customerRefId?: string | null;
  sellerId?: string | null;
  categoryId?: string | null;
  currency?: TrxCurrency;
  dueDate?: string | null;
  notes?: string | null;
  metadata?: JsonObject;
  idempotencyKey: string;
  actorId: string;
  items: readonly CreateOrderItemInput[];
  initialPayments?: readonly InitialPaymentInput[];
}

export interface RegisterPaymentInput {
  orgId: string;
  orderId?: string | null;
  accountId: string;
  sessionId?: string | null;
  categoryId?: string | null;
  referencePaymentId?: string | null;
  direction: PaymentDirection;
  method: PaymentMethod;
  amount: number;
  currency?: TrxCurrency;
  referenceCode?: string | null;
  notes?: string | null;
  idempotencyKey: string;
  actorId: string;
}

export interface VoidPaymentInput {
  paymentId: string;
  reason: string;
  actorId: string;
}

export interface TransferBetweenAccountsInput {
  orgId: string;
  fromAccountId: string;
  toAccountId: string;
  fromSessionId?: string | null;
  toSessionId?: string | null;
  amount: number;
  currency?: TrxCurrency;
  referenceCode?: string | null;
  notes?: string | null;
  idempotencyKey: string;
  actorId: string;
}

export interface OpenCashSessionInput {
  orgId: string;
  accountId: string;
  openingAmount: number;
  notes?: string | null;
  actorId: string;
}

export interface CloseCashSessionInput {
  sessionId: string;
  countedAmount: number;
  notes?: string | null;
  actorId: string;
}

export interface CreateAccountInput {
  orgId: string;
  name: string;
  type: AccountType;
  currency?: TrxCurrency;
  openingBalance?: number;
  metadata?: JsonObject;
}

export interface CreateCategoryInput {
  orgId: string;
  kind: CategoryKind;
  name: string;
  description?: string | null;
}

export type UpdateTrxConfigInput = Partial<TrxConfig> & {
  orgId: string;
  actorId: string;
};

// -----------------------------------------------------------------------------
// DTOs de salida (Results y Consultas)
// -----------------------------------------------------------------------------
export interface CreateOrderResult {
  order: TrxOrder;
  items: readonly TrxOrderItem[];
  payments: readonly TrxPayment[];
  replayedFromIdempotency: boolean;
}

export interface RegisterPaymentResult {
  payment: TrxPayment;
  order: TrxOrder | null;
  replayedFromIdempotency: boolean;
}

export interface VoidPaymentResult {
  payment: TrxPayment;
  order: TrxOrder | null;
}

export interface TransferBetweenAccountsResult {
  transfer: TrxTransfer;
  fromAccountBalance: number;
  toAccountBalance: number;
  replayedFromIdempotency: boolean;
}

export interface CashSessionSummary {
  session: TrxCashSession;
  totalIn: number;
  totalOut: number;
  transfersIn: number;
  transfersOut: number;
  expectedAmount: number;
  byMethod: Readonly<Record<PaymentMethod, number>>;
}

export interface OrderListFilters {
  orgId: string;
  paymentStatus?: readonly OrderPaymentStatus[];
  sellerId?: string;
  customerRefId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface PaymentListFilters {
  orgId: string;
  orderId?: string;
  accountId?: string;
  sessionId?: string;
  categoryId?: string;
  direction?: PaymentDirection;
  method?: PaymentMethod;
  status?: PaymentStatus;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  offset?: number;
}

export interface LedgerSummaryReport {
  orgId: string;
  dateFrom: string;
  dateTo: string;
  currency: TrxCurrency;
  totalIncome: number;
  totalExpense: number;
  netCashFlow: number;
  totalReceivable: number;
  byMethod: Readonly<Record<PaymentMethod, number>>;
  byAccount: readonly {
    accountId: string;
    accountName: string;
    type: AccountType;
    currentBalance: number;
  }[];
}

export interface PaginatedResult<T> {
  items: readonly T[];
  total: number;
  limit: number;
  offset: number;
}
