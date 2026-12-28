export type ModuleDbCategory =
  | "CORE"
  | "OPERATIVO"
  | "DOCUMENTAL"
  | "ANALITICA";

export type ModuleChangeType =
  | "CREATED"
  | "FEATURE_ADDED"
  | "SQL_MIGRATION"
  | "BUGFIX"
  | "PRICE_UPDATE";

export type LabTierName = "Esencial" | "Control" | "Pro";

export interface ModulesCatalogRow {
  id: string;
  slug: string;
  name: string;
  category: ModuleDbCategory;
  commercial_description: string;
  technical_description: string;
  current_version: string;
  sql_file_reference: string | null;
  tiers_pricing: Record<string, number> | null;
  dependencies: string[] | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface ModuleChangelogRow {
  id: string;
  module_slug: string;
  version: string;
  change_type: ModuleChangeType;
  description: string;
  requires_client_migration: boolean;
  created_at: string;
}

export interface LabSynergy {
  color: string;
  title: string;
  text: string;
}

export interface LabTierPreset {
  label: LabTierName;
  color: string;
  price: number;
  days: number;
  enabledIds: string[];
}

export interface LabCapability {
  id: string;
  title: string;
  desc: string;
  price: number;
  days: number;
}

export interface LabChangelogItem {
  id?: string;
  version: string;
  date: string;
  note: string;
  changeType?: ModuleChangeType;
  requiresClientMigration?: boolean;
}

export interface LabFunctionField {
  key: string;
  label: string;
  placeholder: string;
  valid: string;
  error: string;
}

export interface LabFunctionItem {
  id: string;
  family: string;
  humanTitle: string;
  codeName: string;
  summary: string;
  nature: string;
  tier: LabTierName;
  tables: string;
  permission: string;
  fields: LabFunctionField[];
  validHuman: string;
  errorHuman: string;
  validResponse: Record<string, unknown>;
  errorResponse: Record<string, unknown>;
}

export interface LabTableColumn {
  name: string;
  type: string;
  badge: "" | "PK" | "FK";
}

export interface LabTableSchema {
  name: string;
  x: number;
  y: number;
  w: number;
  accent: string;
  desc: string;
  rls: string;
  columns: LabTableColumn[];
  sql: string;
}

export interface LabTableRelation {
  from: string;
  to: string;
}

export interface LabModuleData {
  id: string;
  slug: string;
  title: string;
  shortCode: string;
  category: string;
  dbCategory: ModuleDbCategory;
  version: string;
  status: "Activo" | "Vista previa" | "Inactivo";
  isPersistedInDb: boolean;
  dotColor: string;
  synergySubtitle: string;
  technicalDescription: string;
  sqlFileReference: string | null;
  synergies: LabSynergy[];
  tiers: Record<"esencial" | "control" | "pro", LabTierPreset>;
  capabilities: LabCapability[];
  changelog: LabChangelogItem[];
  functions: LabFunctionItem[];
  tables: LabTableSchema[];
  relations: LabTableRelation[];
}

export interface LabPlannedModule {
  title: string;
  category: string;
  status: string;
}
