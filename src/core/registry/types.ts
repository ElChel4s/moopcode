export type ModuleTier = "ESENCIAL" | "CONTROL" | "PRO";

export type ModuleEndpointProtocol =
  | "SERVER_ACTION"
  | "RPC"
  | "HTTP_POST"
  | "HTTP_GET";

export interface ModuleEndpoint {
  id: string;
  name: string;
  handler: string;
  protocol: ModuleEndpointProtocol;
  domainGroup: string;
  description: string;
  minTier: ModuleTier;
  requiredPermissions: readonly string[];
  playgroundExample: Record<string, unknown>;
}

export interface ModuleManifest {
  slug: string;
  name: string;
  shortCode: string;
  version: string;
  category: string;
  summary: string;
  minTier: ModuleTier;
  monthlyPriceUsd: number;
  isCore: boolean;
  dependencies: readonly string[];
  tables: readonly string[];
  endpoints: readonly ModuleEndpoint[];
}
