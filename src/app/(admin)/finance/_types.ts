export type MovementType = "ingreso" | "gasto";

export type IncomeCategory =
  | "DEV_ANTICIPO"
  | "DEV_SALDO"
  | "HOSTING_MENSUAL"
  | "AJUSTE_POST_GARANTIA"
  | "MODULO_EXTRA";

export type ExpenseCategory =
  | "VPS_INFRA"
  | "DOMINIOS"
  | "API_IA"
  | "SUPABASE_PRO"
  | "OTROS_GASTOS";

export type MovementCategory = IncomeCategory | ExpenseCategory;

export type DbPaymentMethod = "QR" | "TRANSFERENCIA" | "EFECTIVO" | "TARJETA";

export type PaymentMethod = "QR" | "Transferencia" | "Efectivo" | "Tarjeta";

export type HostingUrgency = "Vencido" | "Próximo" | "Cobrado";

export type BillingSubView = "saldos" | "hosting";

export type BillingStatusFilter = "Todos" | "Urgentes" | "Al día";

export type CollectionActionLabel =
  | "Recordatorio WhatsApp"
  | "Aviso de vencimiento"
  | "Suspensión automática"
  | "Servicio reactivado"
  | "Pago recibido";

export interface FinancialMovement {
  id: string;
  date: string;
  monthKey: string;
  description: string;
  clientId?: string;
  client?: string;
  type: MovementType;
  category: MovementCategory;
  method: PaymentMethod;
  amountBs: number;
}

export interface DevBalanceItem {
  id: string;
  client: string;
  city: string;
  project: string;
  paidBs: number;
  totalBs: number;
  dueLabel: string;
}

export interface HostingSubscription {
  id: string;
  client: string;
  city: string;
  planLabel: string;
  feeBs: number;
  nextDueDate: string;
  nextDueLabel: string;
  status: HostingUrgency;
}

export interface CollectionLog {
  id: string;
  timestamp: string;
  client: string;
  action: CollectionActionLabel;
  detail: string;
}

export interface FinanceClientOption {
  id: string;
  name: string;
}

export interface FinanceWorkspaceData {
  movements: FinancialMovement[];
  devBalances: DevBalanceItem[];
  hostings: HostingSubscription[];
  collectionLogs: CollectionLog[];
  clientOptions: FinanceClientOption[];
  pendingQrReceiptsCount: number;
  pendingQrReceiptsBs: number;
  todayIso: string;
  currentMonthKey: string;
}
