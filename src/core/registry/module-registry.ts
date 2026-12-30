import type { ModuleManifest } from "./types";
import { AUTH_RBAC_MANIFEST } from "@/modules/auth-rbac/manifest";
import { TRX_CORE_MANIFEST } from "@/modules/trx-core/manifest";

export const LOCAL_MODULES_REGISTRY: readonly ModuleManifest[] = [
  AUTH_RBAC_MANIFEST,
  TRX_CORE_MANIFEST,
];

export const REGISTERED_MODULES = LOCAL_MODULES_REGISTRY;

const MODULE_MAP = new Map<string, ModuleManifest>(
  LOCAL_MODULES_REGISTRY.map((manifest) => [manifest.slug, manifest])
);

export function listModuleManifests(): readonly ModuleManifest[] {
  return LOCAL_MODULES_REGISTRY;
}

export function getModuleManifest(slug: string): ModuleManifest | undefined {
  return MODULE_MAP.get(slug);
}
