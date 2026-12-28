import { createClient } from "@supabase/supabase-js";

if (typeof window !== "undefined") {
  throw new Error(
    "createAdminSupabase solo puede importarse y ejecutarse en el servidor."
  );
}

/**
 * Cliente administrativo privilegiado de Supabase (Service Role).
 * Uso exclusivo en el servidor para operaciones previas a sesión autenticada
 * o tareas de sistema auditadas. Nunca importar desde componentes "use client".
 */
export function createAdminSupabase() {
  if (typeof window !== "undefined") {
    throw new Error(
      "createAdminSupabase no está permitido en el entorno del navegador."
    );
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error(
      "Faltan NEXT_PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno del servidor."
    );
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
  });
}
