-- =============================================================================
-- MOOPCODE MODULE :: auth-rbac v1.0.0
-- Archivo: 001_schema.sql
-- Esquema exacto sincronizado con las tablas reales en producción y
-- src/modules/auth-rbac/adapters/supabase.adapter.ts
-- Idempotente (safe para re-ejecución).
-- =============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. Perfil de seguridad extendido por usuario (1:1 con auth.users)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_user_security_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email text NULL,
  username text UNIQUE NULL,
  secondary_email text NULL,
  primary_phone text NULL,
  secondary_phone text NULL,
  preferred_mfa_channel text NOT NULL DEFAULT 'TOTP_APP'
    CHECK (preferred_mfa_channel IN (
      'TOTP_APP',
      'EMAIL_OTP',
      'WHATSAPP_OTP',
      'PASSKEY_2FA',
      'BACKUP_CODES'
    )),
  must_change_password boolean NOT NULL DEFAULT false,
  failed_attempts_count integer NOT NULL DEFAULT 0
    CHECK (failed_attempts_count >= 0),
  locked_until timestamptz NULL,
  quick_pin_hash text NULL,
  recovery_pin_hash text NULL,
  backup_codes_hashes text[] NOT NULL DEFAULT '{}'::text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 2. Bitácora de auditoría de autenticación
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_login_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  identifier text NOT NULL,
  login_method text NOT NULL
    CHECK (login_method IN (
      'EMAIL_PASSWORD',
      'USERNAME_PASSWORD',
      'PASSKEY_WEBAUTHN',
      'PIN_PAD',
      'GOOGLE_OAUTH',
      'MAGIC_LINK'
    )),
  status text NOT NULL
    CHECK (status IN (
      'SUCCESS',
      'FAILED',
      'LOCKED',
      'MFA_REQUIRED',
      'MFA_VERIFIED',
      'MFA_FAILED',
      'UNAUTHORIZED_UID',
      'PASSWORD_CHANGED',
      'SESSION_REVOKED',
      'PASSKEY_REGISTERED',
      'PASSKEY_REMOVED'
    )),
  ip_address text NULL,
  user_agent text NULL,
  failure_reason text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_login_logs_user_created
  ON public.auth_login_logs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_auth_login_logs_created_at
  ON public.auth_login_logs (created_at DESC);

-- -----------------------------------------------------------------------------
-- 3. Sesiones activas rastreadas por huella de dispositivo
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_active_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  session_fingerprint text NOT NULL,
  device_label text NOT NULL,
  ip_address text NULL,
  user_agent text NULL,
  last_active_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NULL,
  is_revoked boolean NOT NULL DEFAULT false,
  revoked_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_active_sessions_user_active
  ON public.auth_active_sessions (user_id, is_revoked, last_active_at DESC);

-- -----------------------------------------------------------------------------
-- 4. Solicitudes de recuperación en cascada
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_recovery_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  target_identifier text NOT NULL,
  recovery_channel text NOT NULL
    CHECK (recovery_channel IN (
      'EMAIL_LINK',
      'PHONE_OTP',
      'ADMIN_RESET',
      'SUPERVISOR_APPROVAL',
      'SECURITY_PIN'
    )),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN (
      'PENDING',
      'APPROVED',
      'REJECTED',
      'COMPLETED',
      'EXPIRED'
    )),
  requested_ip text NULL,
  requested_user_agent text NULL,
  approved_by_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  approved_at timestamptz NULL,
  expires_at timestamptz NOT NULL,
  notes text NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_recovery_requests_status
  ON public.auth_recovery_requests (status, created_at DESC);

-- -----------------------------------------------------------------------------
-- 5. Matriz RBAC: roles, permisos y asignaciones usuario-rol
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NULL,
  slug text NOT NULL,
  name text NOT NULL,
  description text NULL,
  is_system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_roles_tenant_slug
  ON public.auth_roles (COALESCE(tenant_id, '00000000-0000-0000-0000-000000000000'::uuid), slug);

CREATE TABLE IF NOT EXISTS public.auth_role_permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role_id uuid NOT NULL REFERENCES public.auth_roles(id) ON DELETE CASCADE,
  permission_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_auth_role_permissions_unique
  ON public.auth_role_permissions (role_id, permission_key);

CREATE TABLE IF NOT EXISTS public.auth_user_roles (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.auth_roles(id) ON DELETE CASCADE,
  tenant_id uuid NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_auth_user_roles_tenant
  ON public.auth_user_roles (tenant_id, user_id);

-- -----------------------------------------------------------------------------
-- 6. Credenciales biométricas Passkeys / WebAuthn
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.auth_webauthn_credentials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  credential_id text NOT NULL UNIQUE,
  friendly_name text NOT NULL,
  device_type text NULL,
  transports text[] NOT NULL DEFAULT '{}'::text[],
  public_key text NULL,
  counter bigint NOT NULL DEFAULT 0 CHECK (counter >= 0),
  last_used_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_auth_webauthn_credentials_user
  ON public.auth_webauthn_credentials (user_id, created_at DESC);

-- -----------------------------------------------------------------------------
-- 7. Trigger automático updated_at para perfiles de seguridad
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_auth_profile_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_auth_profile_updated_at ON public.auth_user_security_profiles;
CREATE TRIGGER trg_touch_auth_profile_updated_at
  BEFORE UPDATE ON public.auth_user_security_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_auth_profile_updated_at();

COMMIT;
