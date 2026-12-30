-- =============================================================================
-- MOOPCODE MODULE :: auth-rbac v1.0.0
-- Archivo: 002_rls.sql
-- Políticas Row Level Security (RLS) y endurecimiento de permisos.
-- Las operaciones anónimas previas al login (ej. resolver alias o registrar
-- intentos fallidos) pasan exclusivamente por el servidor con Service Role.
-- =============================================================================

BEGIN;

-- Salvaguarda de helper administrativo (no sobrescribe si ya existe en 00_core)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'is_factory_admin'
  ) THEN
    EXECUTE $fn$
      CREATE FUNCTION public.is_factory_admin()
      RETURNS boolean
      LANGUAGE sql
      STABLE
      AS $body$
        -- Reemplazar por el UUID real del administrador o resolver vía auth_user_roles
        SELECT auth.uid() = '00000000-0000-0000-0000-000000000000'::uuid;
      $body$;
    $fn$;
  END IF;
END $$;

-- Activar RLS en las 8 tablas del módulo
ALTER TABLE public.auth_user_security_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_login_logs             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_active_sessions        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_recovery_requests      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_roles                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_role_permissions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_user_roles             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.auth_webauthn_credentials   ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 1. auth_user_security_profiles
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "auth_profiles_select_self_or_admin" ON public.auth_user_security_profiles;
CREATE POLICY "auth_profiles_select_self_or_admin"
  ON public.auth_user_security_profiles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_factory_admin());

DROP POLICY IF EXISTS "auth_profiles_write_self_or_admin" ON public.auth_user_security_profiles;
CREATE POLICY "auth_profiles_write_self_or_admin"
  ON public.auth_user_security_profiles
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id OR public.is_factory_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_factory_admin());

-- -----------------------------------------------------------------------------
-- 2. auth_login_logs (sin inserciones anónimas externas)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "auth_login_logs_select_self_or_admin" ON public.auth_login_logs;
CREATE POLICY "auth_login_logs_select_self_or_admin"
  ON public.auth_login_logs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_factory_admin());

DROP POLICY IF EXISTS "auth_login_logs_insert_authenticated" ON public.auth_login_logs;
CREATE POLICY "auth_login_logs_insert_authenticated"
  ON public.auth_login_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND (user_id = auth.uid() OR public.is_factory_admin()));

-- -----------------------------------------------------------------------------
-- 3. auth_active_sessions
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "auth_sessions_manage_self_or_admin" ON public.auth_active_sessions;
CREATE POLICY "auth_sessions_manage_self_or_admin"
  ON public.auth_active_sessions
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id OR public.is_factory_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_factory_admin());

-- -----------------------------------------------------------------------------
-- 4. auth_recovery_requests (sin inserciones anónimas externas)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "auth_recovery_select_admin_or_target" ON public.auth_recovery_requests;
CREATE POLICY "auth_recovery_select_admin_or_target"
  ON public.auth_recovery_requests
  FOR SELECT
  TO authenticated
  USING (auth.uid() = target_user_id OR public.is_factory_admin());

DROP POLICY IF EXISTS "auth_recovery_insert_authenticated" ON public.auth_recovery_requests;
CREATE POLICY "auth_recovery_insert_authenticated"
  ON public.auth_recovery_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL OR public.is_factory_admin());

DROP POLICY IF EXISTS "auth_recovery_update_admin" ON public.auth_recovery_requests;
CREATE POLICY "auth_recovery_update_admin"
  ON public.auth_recovery_requests
  FOR UPDATE
  TO authenticated
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

-- -----------------------------------------------------------------------------
-- 5. auth_roles / auth_role_permissions / auth_user_roles
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "auth_roles_read_authenticated" ON public.auth_roles;
CREATE POLICY "auth_roles_read_authenticated"
  ON public.auth_roles
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "auth_roles_write_admin" ON public.auth_roles;
CREATE POLICY "auth_roles_write_admin"
  ON public.auth_roles
  FOR ALL
  TO authenticated
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "auth_role_permissions_read_authenticated" ON public.auth_role_permissions;
CREATE POLICY "auth_role_permissions_read_authenticated"
  ON public.auth_role_permissions
  FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "auth_role_permissions_write_admin" ON public.auth_role_permissions;
CREATE POLICY "auth_role_permissions_write_admin"
  ON public.auth_role_permissions
  FOR ALL
  TO authenticated
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

DROP POLICY IF EXISTS "auth_user_roles_select_self_or_admin" ON public.auth_user_roles;
CREATE POLICY "auth_user_roles_select_self_or_admin"
  ON public.auth_user_roles
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id OR public.is_factory_admin());

DROP POLICY IF EXISTS "auth_user_roles_write_admin" ON public.auth_user_roles;
CREATE POLICY "auth_user_roles_write_admin"
  ON public.auth_user_roles
  FOR ALL
  TO authenticated
  USING (public.is_factory_admin())
  WITH CHECK (public.is_factory_admin());

-- -----------------------------------------------------------------------------
-- 6. auth_webauthn_credentials
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "auth_webauthn_manage_self_or_admin" ON public.auth_webauthn_credentials;
CREATE POLICY "auth_webauthn_manage_self_or_admin"
  ON public.auth_webauthn_credentials
  FOR ALL
  TO authenticated
  USING (auth.uid() = user_id OR public.is_factory_admin())
  WITH CHECK (auth.uid() = user_id OR public.is_factory_admin());

-- -----------------------------------------------------------------------------
-- 7. Revocar acceso anónimo a resolve_auth_username_email(text) si existe
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'resolve_auth_username_email'
  ) THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.resolve_auth_username_email(text) FROM anon, PUBLIC';
  END IF;
END $$;

COMMIT;
