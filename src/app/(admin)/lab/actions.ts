"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { LOCAL_MODULES_REGISTRY } from "@/core/registry/module-registry";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import { mergeCatalogWithBlueprints } from "@/core/registry/module-blueprints";
import type {
  LabModuleData,
  LabPlannedModule,
  ModuleChangelogRow,
  ModuleChangeType,
  ModuleDbCategory,
  ModulesCatalogRow,
} from "@/core/registry/lab-types";

const DB_CATEGORIES = [
  "CORE",
  "OPERATIVO",
  "DOCUMENTAL",
  "ANALITICA",
] as const;

const CHANGE_TYPES = [
  "CREATED",
  "FEATURE_ADDED",
  "SQL_MIGRATION",
  "BUGFIX",
  "PRICE_UPDATE",
] as const;

const CATEGORY_MAP: Record<string, ModuleDbCategory> = {
  CORE: "CORE",
  "Seguridad y Base": "CORE",
  OPERATIVO: "OPERATIVO",
  Operaciones: "OPERATIVO",
  DOCUMENTAL: "DOCUMENTAL",
  "Documentos y Analítica": "DOCUMENTAL",
  ANALITICA: "ANALITICA",
  "Finanzas y Cobros": "ANALITICA",
};

const createModuleDraftSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "El nombre del módulo debe tener al menos 3 caracteres.")
    .max(100, "El nombre no debe exceder 100 caracteres."),
  category: z.string().trim().min(1, "Selecciona una categoría válida."),
  commercialDescription: z
    .string()
    .trim()
    .max(300, "La descripción comercial no debe superar 300 caracteres.")
    .optional(),
});

const applyModulePatchSchema = z.object({
  slug: z.string().trim().min(1, "El identificador del módulo es obligatorio."),
  newVersion: z
    .string()
    .trim()
    .min(1, "Ingresa el número de nueva versión (ej. 1.2.0).")
    .max(40, "La versión excede la longitud máxima."),
  note: z
    .string()
    .trim()
    .min(3, "Describe brevemente los cambios incluidos en el parche.")
    .max(500, "El resumen del cambio no debe superar 500 caracteres."),
  changeType: z.enum(CHANGE_TYPES).default("SQL_MIGRATION"),
  requiresMigration: z.boolean().default(true),
});

async function requireLabAdmin() {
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
    throw new Error("Identidad no autorizada para el Laboratorio Modular.");
  }

  const { data: isFactoryAdmin, error: rpcError } = await supabase.rpc(
    "is_factory_admin"
  );

  if (!rpcError && isFactoryAdmin === false) {
    throw new Error("Permisos insuficientes: se requiere is_factory_admin().");
  }

  return { supabase, user };
}

function slugifyModuleName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export interface LabDashboardPayload {
  modules: LabModuleData[];
  plannedModules: LabPlannedModule[];
  changelog: ModuleChangelogRow[];
}

export async function getLabDataAction(): Promise<
  | { success: true; data: LabDashboardPayload }
  | { success: false; error: string }
> {
  try {
    const { supabase } = await requireLabAdmin();

    const [catalogRes, changelogRes] = await Promise.all([
      supabase
        .from("modules_catalog")
        .select(
          "id, slug, name, category, commercial_description, technical_description, current_version, sql_file_reference, tiers_pricing, dependencies, is_active, created_at, updated_at"
        )
        .order("created_at", { ascending: true }),
      supabase
        .from("module_changelog")
        .select(
          "id, module_slug, version, change_type, description, requires_client_migration, created_at"
        )
        .order("created_at", { ascending: false })
        .limit(30),
    ]);

    if (catalogRes.error) {
      return {
        success: false,
        error: `No se pudo leer modules_catalog: ${catalogRes.error.message}`,
      };
    }

    const catalogRows = (catalogRes.data ?? []) as ModulesCatalogRow[];
    const changelogRows = (changelogRes.data ?? []) as ModuleChangelogRow[];

    const { modules, plannedModules } = mergeCatalogWithBlueprints({
      catalogRows,
      changelogRows,
      localManifests: LOCAL_MODULES_REGISTRY,
    });

    return {
      success: true,
      data: {
        modules,
        plannedModules,
        changelog: changelogRows,
      },
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudieron cargar los datos del Laboratorio Modular.",
    };
  }
}

export async function createModuleDraftAction(input: {
  name: string;
  category: string;
  commercialDescription?: string;
}): Promise<
  | { success: true; slug: string; name: string }
  | { success: false; error: string }
> {
  const parsed = createModuleDraftSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Datos inválidos para registrar el módulo.",
    };
  }

  const mappedCategory = CATEGORY_MAP[parsed.data.category];
  if (
    !mappedCategory ||
    !(DB_CATEGORIES as readonly string[]).includes(mappedCategory)
  ) {
    return {
      success: false,
      error:
        "Categoría inválida. Debe corresponder a CORE, OPERATIVO, DOCUMENTAL o ANALITICA.",
    };
  }

  try {
    const { supabase } = await requireLabAdmin();
    const baseSlug = slugifyModuleName(parsed.data.name) || "nuevo-modulo";

    const { data: existing } = await supabase
      .from("modules_catalog")
      .select("slug")
      .eq("slug", baseSlug)
      .maybeSingle();

    const finalSlug = existing
      ? `${baseSlug}-${Date.now().toString().slice(-4)}`
      : baseSlug;

    const commercialDescription =
      parsed.data.commercialDescription &&
      parsed.data.commercialDescription.length > 0
        ? parsed.data.commercialDescription
        : `Borrador inicial del módulo ${parsed.data.name} listo para diseño funcional y esquema SQL.`;

    const technicalDescription = `Módulo registrado desde el Laboratorio Modular (${mappedCategory}).`;

    const { error: insertCatalogError } = await supabase
      .from("modules_catalog")
      .insert({
        slug: finalSlug,
        name: parsed.data.name,
        category: mappedCategory,
        commercial_description: commercialDescription,
        technical_description: technicalDescription,
        current_version: "0.1.0",
        sql_file_reference: null,
        tiers_pricing: { ESENCIAL: 150, CONTROL: 350, PRO: 550 },
        dependencies: [],
        is_active: true,
        updated_at: new Date().toISOString(),
      });

    if (insertCatalogError) {
      return {
        success: false,
        error:
          insertCatalogError.message ||
          "No se pudo registrar el borrador en modules_catalog.",
      };
    }

    const { error: insertChangelogError } = await supabase
      .from("module_changelog")
      .insert({
        module_slug: finalSlug,
        version: "0.1.0",
        change_type: "CREATED" satisfies ModuleChangeType,
        description: `Módulo "${parsed.data.name}" registrado en el catálogo base.`,
        requires_client_migration: false,
      });

    if (insertChangelogError) {
      return {
        success: false,
        error:
          insertChangelogError.message ||
          "Se creó el módulo, pero falló el registro inicial en module_changelog.",
      };
    }

    revalidatePath("/lab");
    return {
      success: true,
      slug: finalSlug,
      name: parsed.data.name,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "Error inesperado al registrar el módulo.",
    };
  }
}

export async function applyModulePatchAction(input: {
  slug: string;
  newVersion: string;
  note: string;
  changeType?: ModuleChangeType;
  requiresMigration?: boolean;
}): Promise<
  | { success: true; version: string }
  | { success: false; error: string }
> {
  const parsed = applyModulePatchSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Completa la nueva versión y el resumen del cambio.",
    };
  }

  try {
    const { supabase } = await requireLabAdmin();

    const { data: existingModule, error: lookupError } = await supabase
      .from("modules_catalog")
      .select("id, slug, current_version")
      .eq("slug", parsed.data.slug)
      .maybeSingle();

    if (lookupError || !existingModule) {
      return {
        success: false,
        error:
          "Este módulo aún está en vista previa y no existe en modules_catalog. Regístralo primero para aplicar parches.",
      };
    }

    const { error: updateError } = await supabase
      .from("modules_catalog")
      .update({
        current_version: parsed.data.newVersion,
        updated_at: new Date().toISOString(),
      })
      .eq("slug", parsed.data.slug);

    if (updateError) {
      return {
        success: false,
        error:
          updateError.message ||
          "No se pudo actualizar la versión en modules_catalog.",
      };
    }

    const { error: changelogError } = await supabase
      .from("module_changelog")
      .insert({
        module_slug: parsed.data.slug,
        version: parsed.data.newVersion,
        change_type: parsed.data.changeType,
        description: parsed.data.note,
        requires_client_migration: parsed.data.requiresMigration,
      });

    if (changelogError) {
      return {
        success: false,
        error:
          changelogError.message ||
          "No se pudo registrar el parche en module_changelog.",
      };
    }

    revalidatePath("/lab");
    return {
      success: true,
      version: parsed.data.newVersion,
    };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error
          ? err.message
          : "No se pudo aplicar el parche al módulo.",
    };
  }
}
