import type { ModuleManifest } from "@/core/registry/types";

export const AUTH_RBAC_MANIFEST: ModuleManifest = {
  slug: "auth-rbac",
  name: "Autenticación, RBAC & Seguridad 2FA",
  shortCode: "SEC",
  version: "1.0.0",
  category: "CORE",
  summary:
    "Módulo hexagonal agnóstico a motor SQL para autenticación multi-método, enrolamiento QR TOTP, recuperación en cascada, control de sesiones activas y auditoría.",
  minTier: "ESENCIAL",
  monthlyPriceUsd: 95,
  isCore: true,
  dependencies: [],
  tables: [
    "auth_user_security_profiles",
    "auth_login_logs",
    "auth_active_sessions",
    "auth_recovery_requests",
    "auth_webauthn_credentials",
    "auth_roles",
    "auth_role_permissions",
    "auth_user_roles",
  ],
  endpoints: [
    {
      id: "auth-rbac.sign-in-password",
      name: "Inicio de sesión por correo o usuario",
      handler: "loginAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Acceso",
      description:
        "Valida credenciales con correo electrónico o alias de usuario, aplica políticas de bloqueo e inspecciona requerimiento MFA.",
      minTier: "ESENCIAL",
      requiredPermissions: ["public:auth.login"],
      playgroundExample: {
        identifier: "operador.central",
        password: "ClaveSeguraMoopCode2026!",
      },
    },
    {
      id: "auth-rbac.oauth-passkeys",
      name: "Autenticación y gestión de Passkeys WebAuthn",
      handler: "finalizePasskeyLoginAction / finalizePasskeyEnrollmentAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Passkeys y OAuth",
      description:
        "Autentica y vincula credenciales biométricas WebAuthn (Windows Hello, Touch ID, Face ID) mediante Supabase Passkeys y auditoría en auth_webauthn_credentials.",
      minTier: "CONTROL",
      requiredPermissions: ["public:auth.oauth", "auth:passkey.manage"],
      playgroundExample: {
        friendlyName: "Laptop Principal",
        deviceType: "Windows Hello",
      },
    },
    {
      id: "auth-rbac.enroll-totp-qr",
      name: "Generación de código QR TOTP (Google Authenticator)",
      handler: "enrollMfaAction",
      protocol: "SERVER_ACTION",
      domainGroup: "MFA QR",
      description:
        "Limpia factores previos sin confirmar y emite un nuevo secreto TOTP junto con su código QR SVG listo para escanear.",
      minTier: "CONTROL",
      requiredPermissions: ["auth:mfa.enroll"],
      playgroundExample: {
        friendlyName: "Google Authenticator Principal",
      },
    },
    {
      id: "auth-rbac.verify-totp",
      name: "Verificación de desafío 2FA TOTP",
      handler: "verifyMfaAction",
      protocol: "SERVER_ACTION",
      domainGroup: "MFA QR",
      description:
        "Ejecuta desafío y verificación de 6 dígitos elevando la sesión activa a nivel de garantía AAL2.",
      minTier: "CONTROL",
      requiredPermissions: ["auth:mfa.verify"],
      playgroundExample: {
        factorId: "8d3e45f1-22aa-4c88-90b7-112233445566",
        code: "482910",
      },
    },
    {
      id: "auth-rbac.disable-mfa",
      name: "Desactivación de factor 2FA",
      handler: "disableMfaAction",
      protocol: "SERVER_ACTION",
      domainGroup: "MFA QR",
      description:
        "Desvincula un factor TOTP activo del perfil del operador autenticado.",
      minTier: "CONTROL",
      requiredPermissions: ["auth:mfa.unenroll"],
      playgroundExample: {
        factorId: "8d3e45f1-22aa-4c88-90b7-112233445566",
      },
    },
    {
      id: "auth-rbac.change-password",
      name: "Rotación verificada de contraseña",
      handler: "changePasswordAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Acceso",
      description:
        "Comprueba la contraseña actual mediante cliente sin estado (preservando sesión AAL2) y actualiza la credencial.",
      minTier: "ESENCIAL",
      requiredPermissions: ["auth:password.change"],
      playgroundExample: {
        currentPassword: "ClaveAnterior2025!",
        newPassword: "NuevaClaveBlindada2026!",
        confirmPassword: "NuevaClaveBlindada2026!",
      },
    },
    {
      id: "auth-rbac.update-security-profile",
      name: "Configuración de canales secundarios de respaldo",
      handler: "updateSecurityProfileAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Recuperación en Cascada",
      description:
        "Actualiza alias de usuario, correo secundario, teléfonos de emergencia y canal preferido MFA.",
      minTier: "CONTROL",
      requiredPermissions: ["auth:profile.write"],
      playgroundExample: {
        username: "arquitecto.raiz",
        secondary_email: "respaldo@moopcode.com",
        primary_phone: "+591 70012345",
        secondary_phone: "+591 79954321",
        preferred_mfa_channel: "TOTP_APP",
      },
    },
    {
      id: "auth-rbac.cascade-recovery-request",
      name: "Solicitud de recuperación en cascada",
      handler: "requestRecoveryAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Recuperación en Cascada",
      description:
        "Registra y dispara recuperación por enlace de correo, PIN de seguridad o aprobación jerárquica de supervisor.",
      minTier: "CONTROL",
      requiredPermissions: ["public:auth.recovery.request"],
      playgroundExample: {
        target_identifier: "operador@empresa.com",
        recovery_channel: "SUPERVISOR_APPROVAL",
        notes: "Cambio de dispositivo móvil corporativo.",
      },
    },
    {
      id: "auth-rbac.cascade-recovery-approve",
      name: "Aprobación jerárquica de recuperación",
      handler: "approveRecoveryAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Recuperación en Cascada",
      description:
        "Autoriza solicitudes pendientes de recuperación dejando trazabilidad del aprobador y sello temporal.",
      minTier: "PRO",
      requiredPermissions: ["auth:recovery.approve"],
      playgroundExample: {
        requestId: "c19a7e20-61b4-41c8-a450-987654321000",
      },
    },
    {
      id: "auth-rbac.sessions-management",
      name: "Inventario y revocación de sesiones activas",
      handler: "revokeSessionAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Sesiones",
      description:
        "Lista dispositivos activos por huella criptográfica y permite revocar sesiones remotas individuales o masivas.",
      minTier: "PRO",
      requiredPermissions: ["auth:sessions.revoke"],
      playgroundExample: {
        sessionId: "f51290ab-88c1-4d33-bc19-445566778899",
      },
    },
    {
      id: "auth-rbac.audit-logs",
      name: "Bitácora de auditoría de accesos",
      handler: "getSecurityDashboardDataAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Auditoría",
      description:
        "Consulta los eventos recientes de autenticación, bloqueos, desafíos MFA, rotaciones de clave y cierres remotos.",
      minTier: "CONTROL",
      requiredPermissions: ["auth:logs.read"],
      playgroundExample: {
        limit: 12,
      },
    },
    {
      id: "auth-rbac.rbac-roles-permissions",
      name: "Consulta de roles y permisos RBAC",
      handler: "getUserRolesAndPermissionsAction",
      protocol: "SERVER_ACTION",
      domainGroup: "RBAC",
      description:
        "Resuelve roles asignados por usuario e inquilino junto con la matriz de permisos efectivos desde auth_user_roles, auth_roles y auth_role_permissions.",
      minTier: "CONTROL",
      requiredPermissions: ["auth:rbac.read"],
      playgroundExample: {
        tenantId: "tenant-default",
      },
    },
    {
      id: "auth-rbac.backup-codes-and-quick-pin",
      name: "Códigos de respaldo y PIN rápido / recuperación",
      handler: "updateSecurityProfileAction",
      protocol: "SERVER_ACTION",
      domainGroup: "Credenciales Secundarias",
      description:
        "Gestiona hashes de códigos de respaldo (backup_codes_hashes), PIN de acceso rápido (quick_pin_hash) y PIN de recuperación (recovery_pin_hash) en auth_user_security_profiles.",
      minTier: "CONTROL",
      requiredPermissions: ["auth:profile.write", "auth:mfa.backup_codes"],
      playgroundExample: {
        preferred_mfa_channel: "BACKUP_CODES",
        pinLength: 6,
      },
    },
  ],
};
