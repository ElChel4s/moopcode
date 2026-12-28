export type ServiceStatus = "Activo" | "En prueba" | "Por vencer" | "Pausado";

export type DbServiceStatus =
  | "TRIAL"
  | "ACTIVE"
  | "WARNING_DUE"
  | "SUSPENDED_UNPAID"
  | "CANCELLED";

export type LicenseStatus = "ACTIVE" | "WARNING_DUE" | "SUSPENDED_UNPAID";

export type LifecycleStage =
  | "Prospecto"
  | "Cotizado"
  | "En desarrollo"
  | "Entregado";

export type PipelineStage =
  | "Contacto"
  | "Demo"
  | "Cotizado"
  | "Negociación"
  | "Ganado";

export type DbPipelineStage =
  | "LEAD"
  | "DEMO_SCHEDULED"
  | "QUOTED"
  | "NEGOTIATION"
  | "WON"
  | "LOST";

export type EnvAccessType = "public" | "secret";

export type HostingMode =
  | "Con hosting MoopCode"
  | "Hosting propio del cliente"
  | "Sin hosting aún";

export type QaCategory =
  | "Seguridad"
  | "Funcional"
  | "Infraestructura"
  | "Documentación";

export type TicketKind = "Soporte / Error" | "Cambio / Nuevo módulo";

export type TicketStatus = "Abierto" | "En progreso" | "Resuelto" | "Rechazado";

export type TicketPriority = "Alta" | "Media" | "Baja";

export type ReceiptStatus = "Por verificar" | "Validado" | "Observado";

export type SecretAuditAction = "VIEWED" | "COPIED" | "UPDATED";

export type TelemetrySeverity = "INFO" | "WARN" | "CRITICAL";

export interface ClientActivityLogItem {
  id: string;
  eventType: string;
  details: string;
  createdAt: string;
}

export interface ClientTelemetryAlert {
  id: string;
  severity: TelemetrySeverity;
  moduleSlug: string | null;
  errorMessage: string;
  resolved: boolean;
  createdAt: string;
}

export interface ClientConfigJson {
  lifecycle_stage?: LifecycleStage;
  system_type?: string;
  hosting_mode?: HostingMode;
}

export interface InstalledModule {
  id: string;
  name: string;
  code: string;
  tier: "Esencial" | "Control" | "Pro";
  version: string;
  agreedPriceBs: number;
}

/**
 * Metadata segura de variables de entorno: jamás incluye valores descifrados
 * en el payload SSR inicial.
 */
export interface EnvSecretMetadata {
  id: string;
  key: string;
  type: EnvAccessType;
  updatedAt: string;
}

export interface BackupRecord {
  id: string;
  date: string;
  size: string;
  type: "Automático" | "Manual" | "Pre-migración";
  status: "Verificado" | "Fallido";
  storagePath: string;
}

export interface QaItem {
  id: string;
  category: QaCategory;
  label: string;
  checked: boolean;
  notes?: string | null;
}

export interface SupportTicket {
  id: string;
  code: string;
  title: string;
  description?: string | null;
  kind: TicketKind;
  priority: TicketPriority;
  status: TicketStatus;
  date: string;
  estimatedBs?: number;
  linkedQaId?: string;
}

export interface PaymentReceipt {
  id: string;
  concept: string;
  amountBs: number;
  date: string;
  reference: string;
  bank: string;
  receiptUrl?: string | null;
  status: ReceiptStatus;
  reviewNotes?: string | null;
}

export interface ClientDocument {
  id: string;
  title: string;
  category:
    | "Alcance SRS"
    | "Manual de Usuario"
    | "Diccionario de Datos"
    | "Acta de Entrega";
  version: string;
  updatedAt: string;
  summary: string;
  fileUrl?: string | null;
}

export interface ClientOverviewItem {
  id: string;
  clientCode: string;
  name: string;
  systemType: string;
  sector: string;
  city: string;
  contactName: string;
  phone?: string;
  domain?: string;
  lifecycleStage: LifecycleStage;
  status: ServiceStatus;
  rawServiceStatus: DbServiceStatus;
  serviceMessage: string;
  lastUpdatedAt: string;
  progress: number;
  hoursInvested: number;
  usesHosting: HostingMode;
  nextHostingDue: string;
  hostingFeeBs: number;
  devTotalBs: number;
  devPaidBs: number;
  pendingDevBalanceBs: number;
  portalToken: string;
  openTicketsCount: number;
  pendingReceiptsCount: number;
  openAlertsCount: number;
}

export interface ClientRecord extends ClientOverviewItem {
  modules: InstalledModule[];
  secrets: EnvSecretMetadata[];
  backups: BackupRecord[];
  qaChecklist: QaItem[];
  tickets: SupportTicket[];
  receipts: PaymentReceipt[];
  documents: ClientDocument[];
  activityLogs: ClientActivityLogItem[];
  telemetryAlerts: ClientTelemetryAlert[];
}

export interface ProspectRecord {
  id: string;
  name: string;
  sector: string;
  city: string;
  stage: PipelineStage;
  estimatedBs: number;
  contact: string;
  phone?: string;
  nextStep: string;
}

export interface ClientsOverviewData {
  clients: ClientOverviewItem[];
  prospects: ProspectRecord[];
  pendingMigrationNotice: string | null;
}

export interface ClientDossierData {
  client: ClientRecord | null;
  pendingMigrationNotice: string | null;
}
