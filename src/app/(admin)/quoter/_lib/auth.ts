import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";

export async function verifyQuoterUserIdentity() {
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
    throw new Error("Identidad no autorizada para el Cotizador IA.");
  }

  return { supabase, user };
}

export async function requireQuoterAdmin() {
  const { supabase, user } = await verifyQuoterUserIdentity();

  const { data: isFactoryAdmin, error: rpcError } = await supabase.rpc(
    "is_factory_admin"
  );

  if (rpcError || isFactoryAdmin !== true) {
    throw new Error(
      "Permisos insuficientes: se requiere validación is_factory_admin()."
    );
  }

  return { supabase, user };
}
