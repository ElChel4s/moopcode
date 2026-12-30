import type { ModuleManifest } from "@/core/registry/types";
import { TRX_CORE_MANIFEST } from "@/modules/trx-core/manifest";
import type {
  LabChangelogItem,
  LabModuleData,
  LabPlannedModule,
  ModuleChangelogRow,
  ModuleDbCategory,
  ModulesCatalogRow,
} from "./lab-types";

export const DB_CATEGORY_DISPLAY: Record<ModuleDbCategory, string> = {
  CORE: "Seguridad y Base",
  OPERATIVO: "Operaciones",
  DOCUMENTAL: "Documentos y Analítica",
  ANALITICA: "Finanzas y Cobros",
};

export const LAB_MODULE_BLUEPRINTS: Record<string, LabModuleData> = {
  "auth-rbac": {
    id: "auth-rbac",
    slug: "auth-rbac",
    title: "Autenticación, RBAC & Seguridad 2FA",
    shortCode: "SEC",
    category: "Seguridad y Base",
    dbCategory: "CORE",
    version: "1.0.0",
    status: "Activo",
    isPersistedInDb: true,
    dotColor: "#0D5C54",
    synergySubtitle:
      "Acceso blindado con usuario corto, Google Authenticator (2FA), Passkeys biométricos y control remoto de sesiones.",
    technicalDescription:
      "Módulo hexagonal agnóstico a motor SQL (Supabase Auth + PostgreSQL RLS). Incluye auth_user_security_profiles, auth_login_logs, auth_active_sessions, auth_recovery_requests, auth_webauthn_credentials y matriz RBAC (auth_roles, auth_role_permissions, auth_user_roles).",
    sqlFileReference: "01_mod_auth_rbac.sql + 02_mod_auth_rbac_passkeys.sql",
    synergies: [
      {
        color: "#0D5C54",
        title: "Inventario (INV)",
        text: "Define quién puede ajustar existencias o autorizar salidas de almacén mediante auth_roles y auth_role_permissions.",
      },
      {
        color: "#166088",
        title: "Transacciones (TRX)",
        text: "Permite cambio rápido de operador en mostrador usando quick_pin_hash y trazabilidad en auth_login_logs.",
      },
      {
        color: "#832158",
        title: "Documentos (DOC)",
        text: "Garantiza qué identidad autenticada y con qué nivel AAL firmó o emitió actas y comprobantes.",
      },
    ],
    tiers: {
      esencial: {
        label: "Esencial",
        color: "#0D5C54",
        price: 150,
        days: 1,
        enabledIds: ["password", "recovery", "roles"],
      },
      control: {
        label: "Control",
        color: "#166088",
        price: 350,
        days: 2,
        enabledIds: [
          "password",
          "recovery",
          "roles",
          "pin",
          "google",
          "mfa",
          "sessions",
        ],
      },
      pro: {
        label: "Pro",
        color: "#832158",
        price: 550,
        days: 2,
        enabledIds: [
          "password",
          "recovery",
          "roles",
          "pin",
          "google",
          "mfa",
          "sessions",
          "passkey",
          "cascade",
        ],
      },
    },
    capabilities: [
      {
        id: "password",
        title: "Ingreso con correo o alias corto y contraseña",
        desc: "loginAction resuelve alias mediante resolve_auth_username_email y aplica política de bloqueo.",
        price: 70,
        days: 0.5,
      },
      {
        id: "recovery",
        title: "Recuperación de contraseña por correo",
        desc: "sendPasswordRecoveryEmailAction y completePasswordResetAction mediante callback SSR.",
        price: 40,
        days: 0.25,
      },
      {
        id: "roles",
        title: "Permisos y roles RBAC por inquilino",
        desc: "getUserRolesAndPermissionsAction consulta auth_user_roles, auth_roles y auth_role_permissions.",
        price: 40,
        days: 0.25,
      },
      {
        id: "pin",
        title: "PIN rápido en mostrador y PIN de recuperación",
        desc: "Respaldo cifrado con quick_pin_hash y recovery_pin_hash por operador.",
        price: 50,
        days: 0.25,
      },
      {
        id: "google",
        title: "Ingreso con cuenta corporativa de Google",
        desc: "Inicio OAuth configurable dentro de AUTH_CONFIG.loginMethods.",
        price: 50,
        days: 0.25,
      },
      {
        id: "mfa",
        title: "Verificación en dos pasos con QR TOTP",
        desc: "enrollMfaAction, confirmMfaEnrollmentAction, verifyMfaAction y disableMfaAction.",
        price: 60,
        days: 0.25,
      },
      {
        id: "sessions",
        title: "Control remoto de sesiones y bitácora de auditoría",
        desc: "revokeSessionAction, revokeOtherSessionsAction y getSecurityDashboardDataAction.",
        price: 40,
        days: 0.25,
      },
      {
        id: "passkey",
        title: "Passkeys WebAuthn (Windows Hello / Touch ID)",
        desc: "finalizePasskeyEnrollmentAction, finalizePasskeyLoginAction y deletePasskeyAction sobre @simplewebauthn.",
        price: 120,
        days: 0.5,
      },
      {
        id: "cascade",
        title: "Recuperación en cascada y códigos de respaldo",
        desc: "requestRecoveryAction, approveRecoveryAction y backup_codes_hashes.",
        price: 80,
        days: 0.25,
      },
    ],
    changelog: [
      {
        version: "1.0.0",
        date: "Dic 2026",
        note: "Versión base de auth-rbac con 8 tablas RLS, Passkeys WebAuthn, 2FA TOTP QR, recuperación en cascada y matriz RBAC.",
      },
    ],
    functions: [
      {
        id: "loginAction",
        family: "Acceso e Identidad",
        humanTitle: "Iniciar sesión con correo o usuario corto",
        codeName: "loginAction",
        summary:
          "Valida credenciales con Zod, resuelve alias corto mediante RPC segura y registra auditoría en auth_login_logs.",
        nature: "Server Action",
        tier: "Esencial",
        tables:
          "auth_user_security_profiles, auth_login_logs, auth_active_sessions",
        permission: "public:auth.login",
        fields: [
          {
            key: "identifier",
            label: "Correo electrónico o alias corto",
            placeholder: "operador.central",
            valid: "operador.central",
            error: "usuario-inexistente",
          },
          {
            key: "password",
            label: "Contraseña",
            placeholder: "••••••••",
            valid: "ClaveSeguraMoopCode2026!",
            error: "123",
          },
        ],
        validHuman:
          "Credenciales verificadas; sesión creada y registrada en auth_active_sessions.",
        errorHuman:
          "Acceso rechazado: identificador o contraseña inválidos; intento registrado en auth_login_logs.",
        validResponse: {
          success: true,
          userId: "df778c67-3877-4300-b436-756da7283598",
          requiresMfa: true,
          factorId: "8d3e45f1-22aa-4c88-90b7-112233445566",
        },
        errorResponse: {
          success: false,
          error: "Credenciales inválidas.",
        },
      },
      {
        id: "finalizePasskeyLoginAction",
        family: "Passkeys WebAuthn",
        humanTitle: "Iniciar sesión con Passkey biométrico",
        codeName: "finalizePasskeyLoginAction",
        summary:
          "Verifica firma criptográfica WebAuthn en /api/auth/webauthn/login/verify, valida MOOPCODE_ADMIN_UID y emite sesión SSR.",
        nature: "Criptografía",
        tier: "Pro",
        tables:
          "auth_webauthn_credentials, auth_login_logs, auth_active_sessions",
        permission: "public:auth.oauth",
        fields: [
          {
            key: "friendlyName",
            label: "Dispositivo registrado",
            placeholder: "Laptop Principal",
            valid: "Laptop Principal · Windows Hello",
            error: "Dispositivo revocado",
          },
        ],
        validHuman:
          "Firma WebAuthn validada; counter actualizado y sesión emitida para el equipo.",
        errorHuman:
          "Passkey no reconocido o identidad fuera de STRICT_SINGLE_ADMIN.",
        validResponse: {
          success: true,
          loginMethod: "PASSKEY_WEBAUTHN",
          device: "Laptop Principal · Windows Hello",
        },
        errorResponse: {
          success: false,
          error: "El Passkey seleccionado no está registrado en este entorno.",
        },
      },
      {
        id: "finalizePasskeyEnrollmentAction",
        family: "Passkeys WebAuthn",
        humanTitle: "Vincular nuevo Passkey en este dispositivo",
        codeName: "finalizePasskeyEnrollmentAction",
        summary:
          "Registra llave pública en /api/auth/webauthn/register/verify y persiste metadatos en auth_webauthn_credentials.",
        nature: "Criptografía",
        tier: "Pro",
        tables: "auth_webauthn_credentials, auth_login_logs",
        permission: "auth:passkey.manage",
        fields: [
          {
            key: "friendlyName",
            label: "Nombre del dispositivo",
            placeholder: "Laptop Principal",
            valid: "Laptop Principal",
            error: "",
          },
          {
            key: "deviceType",
            label: "Plataforma biométrica",
            placeholder: "Windows Hello / Touch ID",
            valid: "Windows Hello",
            error: "",
          },
        ],
        validHuman:
          "Passkey vinculado y auditado con evento PASSKEY_REGISTERED.",
        errorHuman:
          "Asigna un nombre válido para el dispositivo antes de registrar la llave.",
        validResponse: {
          success: true,
          credential: {
            friendly_name: "Laptop Principal",
            device_type: "Windows Hello",
          },
        },
        errorResponse: {
          success: false,
          error: "No se pudo finalizar el registro del Passkey.",
        },
      },
      {
        id: "deletePasskeyAction",
        family: "Passkeys WebAuthn",
        humanTitle: "Revocar dispositivo Passkey vinculado",
        codeName: "deletePasskeyAction",
        summary:
          "Elimina la llave pública seleccionada de auth_webauthn_credentials y audita PASSKEY_REMOVED.",
        nature: "Server Action",
        tier: "Pro",
        tables: "auth_webauthn_credentials, auth_login_logs",
        permission: "auth:passkey.manage",
        fields: [
          {
            key: "recordId",
            label: "ID del registro Passkey",
            placeholder: "uuid-del-passkey",
            valid: "9f23ab10-12c4-41d0-91a1-001122334455",
            error: "inexistente",
          },
        ],
        validHuman:
          "Credencial biométrica revocada y removida del inventario.",
        errorHuman: "No se encontró el Passkey solicitado.",
        validResponse: { success: true, status: "PASSKEY_REMOVED" },
        errorResponse: {
          success: false,
          error: "No se encontró el Passkey solicitado.",
        },
      },
      {
        id: "signInWithGoogle",
        family: "Acceso e Identidad",
        humanTitle: "Ingresar con cuenta corporativa Google OAuth",
        codeName: "signInWithGoogle",
        summary:
          "Genera URL OAuth de Supabase Auth verificando política de dominio cuando GOOGLE_OAUTH está habilitado.",
        nature: "OAuth / SSR",
        tier: "Control",
        tables: "auth_user_security_profiles, auth_active_sessions",
        permission: "public:auth.oauth",
        fields: [
          {
            key: "redirectTo",
            label: "URL de retorno callback",
            placeholder: "/auth/callback",
            valid: "https://control.moopcode.com/auth/callback",
            error: "",
          },
        ],
        validHuman:
          "Redirección OAuth generada correctamente hacia el proveedor Google.",
        errorHuman: "Debe indicarse una URL de retorno válida.",
        validResponse: {
          ok: true,
          provider: "google",
          url: "https://accounts.google.com/o/oauth2/v2/auth...",
        },
        errorResponse: { ok: false, error: "URL de callback obligatoria." },
      },
      {
        id: "signInWithPinPad",
        family: "Acceso e Identidad",
        humanTitle: "Acceso rápido con PIN de mostrador",
        codeName: "signInWithPinPad",
        summary:
          "Valida PIN numérico corto (loginWithPinSchema) contra quick_pin_hash para rotación rápida en cajas.",
        nature: "Server Action",
        tier: "Control",
        tables: "auth_user_security_profiles, auth_login_logs",
        permission: "public:auth.pin_login",
        fields: [
          {
            key: "identifier",
            label: "Usuario o correo del operador",
            placeholder: "cajero.turno1",
            valid: "cajero.turno1",
            error: "cajero-invalido",
          },
          {
            key: "pin",
            label: "PIN numérico (4-6 dígitos)",
            placeholder: "4829",
            valid: "4829",
            error: "0000",
          },
        ],
        validHuman:
          "Turno validado contra quick_pin_hash y registrado con login_method PIN_PAD.",
        errorHuman:
          "PIN incorrecto o cuenta temporalmente bloqueada por intentos.",
        validResponse: {
          success: true,
          loginMethod: "PIN_PAD",
          identifier: "cajero.turno1",
        },
        errorResponse: {
          success: false,
          error: "PIN numérico inválido.",
        },
      },
      {
        id: "changePasswordAction",
        family: "Acceso e Identidad",
        humanTitle: "Rotación verificada de contraseña",
        codeName: "changePasswordAction",
        summary:
          "Verifica la clave actual con cliente sin estado (preservando sesión AAL2), actualiza contraseña y registra PASSWORD_CHANGED.",
        nature: "Server Action",
        tier: "Esencial",
        tables: "auth_user_security_profiles, auth_login_logs",
        permission: "auth:password.change",
        fields: [
          {
            key: "currentPassword",
            label: "Contraseña actual",
            placeholder: "ClaveAnterior2025!",
            valid: "ClaveAnterior2025!",
            error: "erronea",
          },
          {
            key: "newPassword",
            label: "Nueva contraseña (mín. 10 caracteres)",
            placeholder: "NuevaClaveBlindada2026!",
            valid: "NuevaClaveBlindada2026!",
            error: "123",
          },
        ],
        validHuman:
          "Contraseña actualizada de forma segura y auditada en auth_login_logs.",
        errorHuman:
          "La contraseña actual no coincide o la nueva clave no cumple la política mínima.",
        validResponse: { success: true, status: "PASSWORD_CHANGED" },
        errorResponse: {
          success: false,
          error: "La contraseña actual es incorrecta.",
        },
      },
      {
        id: "enrollMfaAction",
        family: "MFA TOTP QR y Respaldo",
        humanTitle: "Generar código QR TOTP (Google Authenticator)",
        codeName: "enrollMfaAction",
        summary:
          "Limpia factores previos sin verificar y genera secreto TOTP junto con su SVG QR listo para escanear.",
        nature: "Criptografía",
        tier: "Control",
        tables: "auth.mfa_factors, auth_user_security_profiles",
        permission: "auth:mfa.enroll",
        fields: [
          {
            key: "friendlyName",
            label: "Etiqueta de la app autenticadora",
            placeholder: "Google Authenticator Principal",
            valid: "Google Authenticator Principal",
            error: "",
          },
        ],
        validHuman:
          "Secreto TOTP y código QR SVG emitidos correctamente para vinculación.",
        errorHuman:
          "Indica un nombre descriptivo para identificar este factor 2FA.",
        validResponse: {
          success: true,
          data: {
            factorId: "8d3e45f1-22aa-4c88-90b7-112233445566",
            qrCodeSvg: "<svg>...</svg>",
          },
        },
        errorResponse: {
          success: false,
          error: "No se pudo iniciar el enrolamiento TOTP.",
        },
      },
      {
        id: "verifyMfaAction",
        family: "MFA TOTP QR y Respaldo",
        humanTitle: "Confirmar desafío TOTP de 6 dígitos",
        codeName: "verifyMfaAction / confirmMfaEnrollmentAction",
        summary:
          "Ejecuta challenge y verify TOTP de 6 dígitos elevando la sesión SSR al nivel de garantía AAL2.",
        nature: "Criptografía",
        tier: "Control",
        tables: "auth.mfa_factors, auth_login_logs",
        permission: "auth:mfa.verify",
        fields: [
          {
            key: "factorId",
            label: "Identificador del factor TOTP",
            placeholder: "8d3e45f1-22aa-4c88-90b7-112233445566",
            valid: "8d3e45f1-22aa-4c88-90b7-112233445566",
            error: "factor-invalido",
          },
          {
            key: "code",
            label: "Código de 6 dígitos",
            placeholder: "482910",
            valid: "482910",
            error: "000000",
          },
        ],
        validHuman:
          "Código TOTP validado; sesión elevada a AAL2 y registrada como MFA_VERIFIED.",
        errorHuman:
          "Código inválido o expirado; evento MFA_FAILED guardado en bitácora.",
        validResponse: { success: true, aal: "aal2", status: "MFA_VERIFIED" },
        errorResponse: {
          success: false,
          error: "Código 2FA inválido o expirado.",
        },
      },
      {
        id: "disableMfaAction",
        family: "MFA TOTP QR y Respaldo",
        humanTitle: "Desactivar factor TOTP 2FA",
        codeName: "disableMfaAction",
        summary:
          "Desvincula el factor TOTP verificado de la cuenta del operador autenticado.",
        nature: "Criptografía",
        tier: "Control",
        tables: "auth.mfa_factors, auth_login_logs",
        permission: "auth:mfa.unenroll",
        fields: [
          {
            key: "factorId",
            label: "Factor TOTP activo",
            placeholder: "8d3e45f1-22aa-4c88-90b7-112233445566",
            valid: "8d3e45f1-22aa-4c88-90b7-112233445566",
            error: "",
          },
        ],
        validHuman:
          "Factor TOTP desactivado correctamente del perfil de seguridad.",
        errorHuman: "Indica el factorId válido que deseas desvincular.",
        validResponse: { success: true, unverified: true },
        errorResponse: {
          success: false,
          error: "No se pudo desactivar el factor 2FA.",
        },
      },
      {
        id: "sendPasswordRecoveryEmailAction",
        family: "Recuperación de Cuenta",
        humanTitle: "Enviar enlace de recuperación por correo",
        codeName: "sendPasswordRecoveryEmailAction",
        summary:
          "Invoca resetPasswordForEmail hacia /auth/callback?next=/login/reset-password y audita la solicitud.",
        nature: "Server Action",
        tier: "Esencial",
        tables: "auth_login_logs, auth_recovery_requests",
        permission: "public:auth.recovery.request",
        fields: [
          {
            key: "email",
            label: "Correo de recuperación",
            placeholder: "marcelpro365@gmail.com",
            valid: "marcelpro365@gmail.com",
            error: "correo-invalido",
          },
        ],
        validHuman:
          "Enlace temporal de recuperación despachado vía Supabase Auth.",
        errorHuman: "Ingresa una dirección de correo electrónico válida.",
        validResponse: {
          success: true,
          redirectTo: "/auth/callback?next=/login/reset-password",
        },
        errorResponse: {
          success: false,
          error: "Correo electrónico inválido.",
        },
      },
      {
        id: "completePasswordResetAction",
        family: "Recuperación de Cuenta",
        humanTitle: "Definir nueva contraseña desde enlace",
        codeName: "completePasswordResetAction",
        summary:
          "Actualiza la clave dentro de la sesión de recuperación SSR y limpia must_change_password.",
        nature: "Server Action",
        tier: "Esencial",
        tables: "auth_user_security_profiles, auth_login_logs",
        permission: "auth:password.reset_session",
        fields: [
          {
            key: "newPassword",
            label: "Nueva contraseña",
            placeholder: "ClaveRecuperada2026!",
            valid: "ClaveRecuperada2026!",
            error: "123",
          },
        ],
        validHuman:
          "Contraseña restablecida y evento PASSWORD_CHANGED registrado.",
        errorHuman:
          "La nueva contraseña debe tener al menos 10 caracteres.",
        validResponse: { success: true, must_change_password: false },
        errorResponse: {
          success: false,
          error: "La nueva contraseña no cumple el mínimo de seguridad.",
        },
      },
      {
        id: "requestRecoveryAction",
        family: "Recuperación de Cuenta",
        humanTitle: "Solicitar recuperación en cascada o supervisor",
        codeName: "requestRecoveryAction / approveRecoveryAction",
        summary:
          "Registra solicitud en auth_recovery_requests usando cliente privilegiado de servidor y permite aprobación jerárquica.",
        nature: "Server Action",
        tier: "Pro",
        tables: "auth_recovery_requests, auth_login_logs",
        permission: "public:auth.recovery.request / auth:recovery.approve",
        fields: [
          {
            key: "target_identifier",
            label: "Correo o alias afectado",
            placeholder: "operador@empresa.com",
            valid: "operador@empresa.com",
            error: "",
          },
          {
            key: "recovery_channel",
            label: "Canal en cascada",
            placeholder: "SUPERVISOR_APPROVAL",
            valid: "SUPERVISOR_APPROVAL",
            error: "INVALID_CHANNEL",
          },
        ],
        validHuman:
          "Solicitud PENDING creada en auth_recovery_requests lista para aprobación administrativa.",
        errorHuman:
          "Completa el identificador y un canal permitido (EMAIL_LINK, PHONE_OTP, ADMIN_RESET, SUPERVISOR_APPROVAL, SECURITY_PIN).",
        validResponse: {
          success: true,
          status: "PENDING",
          recovery_channel: "SUPERVISOR_APPROVAL",
        },
        errorResponse: {
          success: false,
          error: "Datos de recuperación incompletos.",
        },
      },
      {
        id: "updateSecurityProfileAction",
        family: "Perfil, Sesiones, RBAC y Auditoría",
        humanTitle: "Actualizar alias, respaldo, códigos y PINs",
        codeName: "updateSecurityProfileAction",
        summary:
          "Guarda username corto, secondary_email, teléfonos de respaldo, canal MFA preferido y columnas de seguridad en auth_user_security_profiles.",
        nature: "Server Action",
        tier: "Esencial",
        tables: "auth_user_security_profiles",
        permission: "auth:profile.write",
        fields: [
          {
            key: "username",
            label: "Alias corto",
            placeholder: "arquitecto.raiz",
            valid: "arquitecto.raiz",
            error: "",
          },
          {
            key: "secondary_email",
            label: "Correo secundario",
            placeholder: "respaldo@moopcode.com",
            valid: "respaldo@moopcode.com",
            error: "sin-arroba",
          },
        ],
        validHuman:
          "Perfil extendido sincronizado en public.auth_user_security_profiles.",
        errorHuman:
          "El correo secundario o alias no cumple el formato requerido.",
        validResponse: {
          success: true,
          profile: {
            username: "arquitecto.raiz",
            secondary_email: "respaldo@moopcode.com",
            preferred_mfa_channel: "TOTP_APP",
          },
        },
        errorResponse: {
          success: false,
          error: "Formato de correo secundario inválido.",
        },
      },
      {
        id: "revokeSessionAction",
        family: "Perfil, Sesiones, RBAC y Auditoría",
        humanTitle: "Revocar sesiones activas remotas",
        codeName: "revokeSessionAction / revokeOtherSessionsAction",
        summary:
          "Marca is_revoked = true y revoked_at en auth_active_sessions para cerrar equipos específicos o todas las demás sesiones.",
        nature: "Server Action",
        tier: "Control",
        tables: "auth_active_sessions, auth_login_logs",
        permission: "auth:sessions.revoke",
        fields: [
          {
            key: "sessionId",
            label: "ID de sesión activa",
            placeholder: "f51290ab-88c1-4d33-bc19-445566778899",
            valid: "f51290ab-88c1-4d33-bc19-445566778899",
            error: "",
          },
        ],
        validHuman:
          "Sesión remota revocada y auditada con evento SESSION_REVOKED.",
        errorHuman: "Se requiere un identificador de sesión válido.",
        validResponse: { success: true, status: "SESSION_REVOKED" },
        errorResponse: {
          success: false,
          error: "Identificador de sesión obligatorio.",
        },
      },
      {
        id: "getUserRolesAndPermissionsAction",
        family: "Perfil, Sesiones, RBAC y Auditoría",
        humanTitle: "Consultar roles y permisos RBAC efectivos",
        codeName: "getUserRolesAndPermissionsAction",
        summary:
          "Cruza auth_user_roles, auth_roles y auth_role_permissions para resolver los permisos efectivos por usuario e inquilino.",
        nature: "Consulta",
        tier: "Esencial",
        tables: "auth_user_roles, auth_roles, auth_role_permissions",
        permission: "auth:rbac.read",
        fields: [
          {
            key: "tenantId",
            label: "Filtro tenantId (opcional)",
            placeholder: "tenant-default",
            valid: "tenant-default",
            error: "tenant-no-existe",
          },
        ],
        validHuman:
          "Roles y matriz de permisos resueltos desde las 3 tablas RBAC.",
        errorHuman:
          "No se encontraron asignaciones para ese inquilino.",
        validResponse: {
          success: true,
          roles: [
            {
              roleSlug: "factory-admin",
              roleName: "Administrador de Plataforma",
              permissions: [
                "auth:rbac.read",
                "auth:sessions.revoke",
                "auth:logs.read",
                "lab:modules.manage",
              ],
            },
          ],
        },
        errorResponse: {
          success: true,
          roles: [],
        },
      },
      {
        id: "getSecurityDashboardDataAction",
        family: "Perfil, Sesiones, RBAC y Auditoría",
        humanTitle: "Obtener panel de seguridad y bitácora de accesos",
        codeName: "getSecurityDashboardDataAction",
        summary:
          "Consolida perfil extendido, factores TOTP, Passkeys, sesiones activas y los últimos 20 eventos de auth_login_logs.",
        nature: "Consulta",
        tier: "Control",
        tables:
          "auth_user_security_profiles, auth_active_sessions, auth_webauthn_credentials, auth_login_logs",
        permission: "auth:logs.read",
        fields: [
          {
            key: "limit",
            label: "Límite de registros de bitácora",
            placeholder: "20",
            valid: "20",
            error: "0",
          },
        ],
        validHuman:
          "Panel completo de /security hidratado desde Supabase SSR.",
        errorHuman: "El límite debe ser un entero positivo.",
        validResponse: {
          success: true,
          currentAal: "aal2",
          activeSessionsCount: 1,
          loginLogsCount: 20,
        },
        errorResponse: {
          success: false,
          error: "No se pudo consultar la bitácora de seguridad.",
        },
      },
    ],
    tables: [
      {
        name: "auth_user_security_profiles",
        x: 24,
        y: 24,
        w: 264,
        accent: "#0D5C54",
        desc: "Perfil extendido de seguridad: alias corto, respaldos, canales MFA, PINs cifrados y códigos de emergencia.",
        rls: "public.is_factory_admin() OR auth.uid() = user_id (DELETE solo is_factory_admin).",
        columns: [
          { name: "user_id", type: "uuid", badge: "PK" },
          { name: "email", type: "text", badge: "" },
          { name: "username", type: "text", badge: "" },
          { name: "preferred_mfa_channel", type: "text", badge: "" },
          { name: "quick_pin_hash", type: "text", badge: "" },
          { name: "backup_codes_hashes", type: "text[]", badge: "" },
        ],
        sql: `CREATE TABLE public.auth_user_security_profiles (\n  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,\n  email text NULL,\n  username text NULL UNIQUE,\n  secondary_email text NULL,\n  primary_phone text NULL,\n  secondary_phone text NULL,\n  preferred_mfa_channel text NOT NULL DEFAULT 'TOTP_APP',\n  quick_pin_hash text NULL,\n  recovery_pin_hash text NULL,\n  backup_codes_hashes text[] NOT NULL DEFAULT '{}',\n  must_change_password boolean NOT NULL DEFAULT false,\n  failed_attempts_count integer NOT NULL DEFAULT 0,\n  locked_until timestamptz NULL,\n  created_at timestamptz NOT NULL DEFAULT now(),\n  updated_at timestamptz NOT NULL DEFAULT now()\n);`,
      },
      {
        name: "auth_login_logs",
        x: 318,
        y: 24,
        w: 264,
        accent: "#0D5C54",
        desc: "Bitácora inmutable de accesos, fallos, desafíos MFA, cambios de clave y eventos Passkey.",
        rls: "INSERT restringido a sesión autenticada/servidor (createAdminSupabase para pre-sesión); SELECT admin o propio.",
        columns: [
          { name: "id", type: "uuid", badge: "PK" },
          { name: "user_id", type: "uuid", badge: "FK" },
          { name: "identifier", type: "text", badge: "" },
          { name: "login_method", type: "text", badge: "" },
          { name: "status", type: "text", badge: "" },
          { name: "ip_address", type: "text", badge: "" },
        ],
        sql: `CREATE TABLE public.auth_login_logs (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,\n  identifier text NOT NULL,\n  login_method text NOT NULL,\n  status text NOT NULL,\n  ip_address text NULL,\n  user_agent text NULL,\n  failure_reason text NULL,\n  created_at timestamptz NOT NULL DEFAULT now()\n);`,
      },
      {
        name: "auth_active_sessions",
        x: 612,
        y: 24,
        w: 264,
        accent: "#166088",
        desc: "Inventario de dispositivos y navegadores activos con revocación remota.",
        rls: "public.is_factory_admin() OR auth.uid() = user_id (FOR ALL).",
        columns: [
          { name: "id", type: "uuid", badge: "PK" },
          { name: "user_id", type: "uuid", badge: "FK" },
          { name: "session_fingerprint", type: "text", badge: "" },
          { name: "device_label", type: "text", badge: "" },
          { name: "is_revoked", type: "boolean", badge: "" },
        ],
        sql: `CREATE TABLE public.auth_active_sessions (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,\n  session_fingerprint text NOT NULL,\n  device_label text NOT NULL,\n  ip_address text NULL,\n  user_agent text NULL,\n  last_active_at timestamptz NOT NULL DEFAULT now(),\n  expires_at timestamptz NULL,\n  is_revoked boolean NOT NULL DEFAULT false,\n  revoked_at timestamptz NULL,\n  created_at timestamptz NOT NULL DEFAULT now(),\n  UNIQUE (user_id, session_fingerprint)\n);`,
      },
      {
        name: "auth_recovery_requests",
        x: 24,
        y: 244,
        w: 264,
        accent: "#832158",
        desc: "Solicitudes de desbloqueo o recuperación en cascada con aprobación de supervisor.",
        rls: "INSERT controlado (createAdminSupabase sin sesión); SELECT admin o target_user_id; UPDATE solo is_factory_admin().",
        columns: [
          { name: "id", type: "uuid", badge: "PK" },
          { name: "target_user_id", type: "uuid", badge: "FK" },
          { name: "recovery_channel", type: "text", badge: "" },
          { name: "status", type: "text", badge: "" },
          { name: "approved_by_user_id", type: "uuid", badge: "FK" },
        ],
        sql: `CREATE TABLE public.auth_recovery_requests (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  target_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,\n  target_identifier text NOT NULL,\n  recovery_channel text NOT NULL,\n  status text NOT NULL DEFAULT 'PENDING',\n  requested_ip text NULL,\n  requested_user_agent text NULL,\n  approved_by_user_id uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,\n  approved_at timestamptz NULL,\n  expires_at timestamptz NOT NULL,\n  notes text NULL,\n  created_at timestamptz NOT NULL DEFAULT now()\n);`,
      },
      {
        name: "auth_webauthn_credentials",
        x: 318,
        y: 244,
        w: 264,
        accent: "#832158",
        desc: "Llaves públicas WebAuthn (COSE base64url) y contador anti-clonación para Passkeys.",
        rls: "public.is_factory_admin() OR auth.uid() = user_id (escritura de verificación login vía createAdminSupabase).",
        columns: [
          { name: "id", type: "uuid", badge: "PK" },
          { name: "user_id", type: "uuid", badge: "FK" },
          { name: "credential_id", type: "text", badge: "" },
          { name: "public_key", type: "text", badge: "" },
          { name: "counter", type: "bigint", badge: "" },
          { name: "friendly_name", type: "text", badge: "" },
        ],
        sql: `CREATE TABLE public.auth_webauthn_credentials (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,\n  credential_id text NOT NULL UNIQUE,\n  public_key text NOT NULL,\n  counter bigint NOT NULL DEFAULT 0,\n  friendly_name text NOT NULL,\n  device_type text NULL,\n  transports text[] NOT NULL DEFAULT '{}',\n  last_used_at timestamptz NULL,\n  created_at timestamptz NOT NULL DEFAULT now()\n);`,
      },
      {
        name: "auth_roles",
        x: 612,
        y: 244,
        w: 264,
        accent: "#166088",
        desc: "Catálogo de roles por inquilino y roles de sistema para control RBAC.",
        rls: "Lectura controlada por inquilino; gestión administrativa bajo public.is_factory_admin().",
        columns: [
          { name: "id", type: "uuid", badge: "PK" },
          { name: "tenant_id", type: "uuid", badge: "" },
          { name: "slug", type: "text", badge: "" },
          { name: "name", type: "text", badge: "" },
          { name: "is_system", type: "boolean", badge: "" },
        ],
        sql: `CREATE TABLE public.auth_roles (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  tenant_id uuid NULL,\n  slug text NOT NULL,\n  name text NOT NULL,\n  description text NULL,\n  is_system boolean NOT NULL DEFAULT false,\n  created_at timestamptz NOT NULL DEFAULT now()\n);`,
      },
      {
        name: "auth_role_permissions",
        x: 24,
        y: 464,
        w: 264,
        accent: "#166088",
        desc: "Permisos granulares asociados a cada rol del catálogo RBAC.",
        rls: "RLS activo; lectura para verificación de permisos y escritura bajo public.is_factory_admin().",
        columns: [
          { name: "id", type: "uuid", badge: "PK" },
          { name: "role_id", type: "uuid", badge: "FK" },
          { name: "permission_key", type: "text", badge: "" },
          { name: "created_at", type: "timestamptz", badge: "" },
        ],
        sql: `CREATE TABLE public.auth_role_permissions (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  role_id uuid NOT NULL REFERENCES public.auth_roles(id) ON DELETE CASCADE,\n  permission_key text NOT NULL,\n  created_at timestamptz NOT NULL DEFAULT now()\n);`,
      },
      {
        name: "auth_user_roles",
        x: 318,
        y: 464,
        w: 264,
        accent: "#0D5C54",
        desc: "Asignación de roles por usuario y ámbito multi-inquilino (tenant_id).",
        rls: "El usuario consulta sus asignaciones (auth.uid() = user_id) o administración global con is_factory_admin().",
        columns: [
          { name: "id", type: "uuid", badge: "PK" },
          { name: "user_id", type: "uuid", badge: "FK" },
          { name: "role_id", type: "uuid", badge: "FK" },
          { name: "tenant_id", type: "uuid", badge: "" },
          { name: "created_at", type: "timestamptz", badge: "" },
        ],
        sql: `CREATE TABLE public.auth_user_roles (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,\n  role_id uuid NOT NULL REFERENCES public.auth_roles(id) ON DELETE CASCADE,\n  tenant_id uuid NULL,\n  created_at timestamptz NOT NULL DEFAULT now()\n);`,
      },
    ],
    relations: [
      { from: "auth_user_security_profiles", to: "auth_login_logs" },
      { from: "auth_user_security_profiles", to: "auth_active_sessions" },
      { from: "auth_user_security_profiles", to: "auth_recovery_requests" },
      { from: "auth_user_security_profiles", to: "auth_webauthn_credentials" },
      { from: "auth_user_security_profiles", to: "auth_user_roles" },
      { from: "auth_user_roles", to: "auth_roles" },
      { from: "auth_role_permissions", to: "auth_roles" },
    ],
  },
  "trx-core": {
    id: TRX_CORE_MANIFEST.slug,
    slug: TRX_CORE_MANIFEST.slug,
    title: TRX_CORE_MANIFEST.name,
    shortCode: TRX_CORE_MANIFEST.shortCode,
    category: "Finanzas y Cobros",
    dbCategory: "OPERATIVO",
    version: TRX_CORE_MANIFEST.version,
    status: "Activo",
    isPersistedInDb: false,
    dotColor: "#166088",
    synergySubtitle: TRX_CORE_MANIFEST.summary,
    technicalDescription:
      "Módulo transaccional agnóstico a motor SQL (PostgreSQL/Supabase NUMERIC(14,2), cero FLOAT). Incluye 10 tablas trx_*, 5 RPCs atómicas con SELECT ... FOR UPDATE, idempotencia nativa, pagos mixtos, arqueo de caja, soft-void auditable y adaptador mock para sandbox.",
    sqlFileReference:
      "001_schema.sql + 002_rpc.sql + 003_rls.sql",
    synergies: [
      {
        color: "#0D5C54",
        title: "Seguridad y RBAC (SEC)",
        text: "Consume permisos granulares (trx:orders.write, trx:payments.void, trx:sessions.manage) y actorId desde auth-rbac.",
      },
      {
        color: "#166088",
        title: "Inventario (INV)",
        text: "Enlaza cada línea mediante item_ref_id opcional en trx_order_items sin acoplar ambos módulos.",
      },
      {
        color: "#832158",
        title: "Documentos y Analítica (DOC)",
        text: "Alimenta comprobantes, arqueos imprimibles y reportes gerenciales con bitácora inmutable trx_audit_log.",
      },
    ],
    tiers: {
      esencial: {
        label: "Esencial",
        color: "#0D5C54",
        price: 250,
        days: 1,
        enabledIds: ["trx_accounts", "trx_orders", "trx_payments"],
      },
      control: {
        label: "Control",
        color: "#166088",
        price: 450,
        days: 2,
        enabledIds: [
          "trx_accounts",
          "trx_orders",
          "trx_payments",
          "trx_sessions",
          "trx_receivables",
          "trx_reports",
        ],
      },
      pro: {
        label: "Pro",
        color: "#832158",
        price: 650,
        days: 3,
        enabledIds: [
          "trx_accounts",
          "trx_orders",
          "trx_payments",
          "trx_sessions",
          "trx_receivables",
          "trx_reports",
          "trx_transfers",
          "trx_void_refund",
          "trx_audit",
        ],
      },
    },
    capabilities: [
      {
        id: "trx_accounts",
        title: "Configuración, cuentas y categorías dinámicas",
        desc: "Multi-cuenta (CASH, BANK, QR, WALLET) y categorías personalizables de ingreso/egreso.",
        price: 80,
        days: 0.25,
      },
      {
        id: "trx_orders",
        title: "Órdenes con numeración atómica y pagos mixtos",
        desc: "Creación de pedidos con ítems, descuentos, impuestos opcionales y pago mixto inicial (Efectivo + QR).",
        price: 100,
        days: 0.5,
      },
      {
        id: "trx_payments",
        title: "Cobros, abonos y gastos con idempotencia",
        desc: "Registro atómico IN/OUT con recálculo automático de saldos de cuenta y orden.",
        price: 70,
        days: 0.25,
      },
      {
        id: "trx_sessions",
        title: "Apertura y cierre de caja con arqueo",
        desc: "Un solo turno OPEN por cuenta, cálculo de saldo esperado y diferencia (Cuadrada, Sobrante o Faltante).",
        price: 80,
        days: 0.5,
      },
      {
        id: "trx_receivables",
        title: "Cuentas por cobrar (PENDING / PARTIAL)",
        desc: "Seguimiento de vencimientos, anticipos y abonos parciales en tiempo real.",
        price: 60,
        days: 0.25,
      },
      {
        id: "trx_reports",
        title: "Reportes diarios y consolidado por método",
        desc: "Desglose por CASH, QR, TRANSFER y CARD sin distorsión por transferencias internas.",
        price: 60,
        days: 0.25,
      },
      {
        id: "trx_transfers",
        title: "Transferencias internas entre cuentas y cajas",
        desc: "Bloqueo determinista anti-deadlocks que mueve saldos sin inflar ingresos ni gastos.",
        price: 70,
        days: 0.25,
      },
      {
        id: "trx_void_refund",
        title: "Anulación lógica (Soft-Void) y reembolsos",
        desc: "Motivo obligatorio, bloqueo post-cierre configurable y reembolso vinculado por referencePaymentId.",
        price: 70,
        days: 0.5,
      },
      {
        id: "trx_audit",
        title: "Bitácora inmutable de auditoría financiera",
        desc: "Tabla trx_audit_log protegida por trigger contra UPDATE y DELETE con snapshots before/after.",
        price: 60,
        days: 0.25,
      },
    ],
    changelog: [
      {
        version: TRX_CORE_MANIFEST.version,
        date: "Dic 2026",
        note: "Versión inicial 1.0.0 de trx-core con motor puro de cálculos/validadores, 10 tablas NUMERIC(14,2), 5 RPCs atómicas, RLS multi-org y sandbox interactivo.",
      },
    ],
    functions: TRX_CORE_MANIFEST.endpoints.map((ep) => ({
      id: ep.id,
      family: ep.domainGroup,
      humanTitle: ep.name,
      codeName: ep.handler,
      summary: ep.description,
      nature: ep.protocol,
      tier:
        ep.minTier === "ESENCIAL"
          ? "Esencial"
          : ep.minTier === "CONTROL"
            ? "Control"
            : "Pro",
      tables: TRX_CORE_MANIFEST.tables.join(", "),
      permission: ep.requiredPermissions.join(", "),
      fields: Object.entries(ep.playgroundExample).map(([key, value]) => ({
        key,
        label: key,
        placeholder: String(value),
        valid: String(value),
        error: "",
      })),
      validHuman: `Operación ${ep.name} ejecutada correctamente.`,
      errorHuman: `No se pudo validar ${ep.name} con los datos ingresados.`,
      validResponse: {
        ok: true,
        handler: ep.handler,
        data: ep.playgroundExample,
      },
      errorResponse: { ok: false, code: "VALIDATION_ERROR" },
    })),
    tables: TRX_CORE_MANIFEST.tables.map((tableName, idx) => ({
      name: tableName,
      x: 24 + (idx % 3) * 294,
      y: 24 + Math.floor(idx / 3) * 210,
      w: 264,
      accent: idx < 4 ? "#0D5C54" : idx < 8 ? "#166088" : "#832158",
      desc: `Tabla del esquema transaccional trx-core (${tableName}).`,
      rls: "RLS activo aislado por org_id mediante public.trx_current_org_id().",
      columns: [
        { name: "id", type: "uuid", badge: "PK" },
        { name: "org_id", type: "uuid", badge: "" },
        { name: "created_at", type: "timestamptz", badge: "" },
      ],
      sql: `-- Ver definición completa en src/modules/trx-core/sql/001_schema.sql (${tableName})`,
    })),
    relations: [
      { from: "trx_orders", to: "trx_order_items" },
      { from: "trx_orders", to: "trx_payments" },
      { from: "trx_accounts", to: "trx_cash_sessions" },
      { from: "trx_accounts", to: "trx_payments" },
      { from: "trx_accounts", to: "trx_transfers" },
    ],
  },
};

export const INITIAL_PLANNED_MODULES: readonly LabPlannedModule[] = [
  {
    title: "Inventario, Lotes y Kardex",
    category: "Operaciones",
    status: "Próximamente",
  },
  {
    title: "Documentos, Actas y Firmas",
    category: "Documentos y Analítica",
    status: "Próximamente",
  },
  {
    title: "Analítica y Tableros Gerenciales",
    category: "Documentos y Analítica",
    status: "Próximamente",
  },
];

function formatShortDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-BO", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function buildShortCode(slug: string, manifest?: ModuleManifest): string {
  if (manifest?.shortCode) return manifest.shortCode;
  const parts = slug.split(/[-_]/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}${parts[1][1] ?? ""}`.toUpperCase();
  }
  return slug.slice(0, 3).toUpperCase();
}

function buildGenericModuleFromCatalogRow(
  row: ModulesCatalogRow,
  changelogItems: LabChangelogItem[],
  manifest?: ModuleManifest
): LabModuleData {
  const pricing = row.tiers_pricing ?? {};
  const esPrice = Number(pricing.ESENCIAL ?? pricing.esencial ?? 150);
  const ctrlPrice = Number(pricing.CONTROL ?? pricing.control ?? 350);
  const proPrice = Number(pricing.PRO ?? pricing.pro ?? 550);
  const shortCode = buildShortCode(row.slug, manifest);

  const defaultFunctions =
    manifest && manifest.endpoints.length > 0
      ? manifest.endpoints.map((ep) => ({
          id: ep.id,
          family: ep.domainGroup,
          humanTitle: ep.name,
          codeName: ep.handler,
          summary: ep.description,
          nature: ep.protocol,
          tier: (ep.minTier === "ESENCIAL"
            ? "Esencial"
            : ep.minTier === "CONTROL"
              ? "Control"
              : "Pro") as "Esencial" | "Control" | "Pro",
          tables: manifest.tables.join(", ") || `${row.slug}_records`,
          permission: ep.requiredPermissions.join(", ") || "Administrador",
          fields: Object.entries(ep.playgroundExample).map(([k, v]) => ({
            key: k,
            label: k,
            placeholder: String(v),
            valid: String(v),
            error: "",
          })),
          validHuman: `Operación ${ep.name} ejecutada correctamente.`,
          errorHuman: `No se pudo validar ${ep.name} con los parámetros ingresados.`,
          validResponse: {
            ok: true,
            handler: ep.handler,
            data: ep.playgroundExample,
          },
          errorResponse: { ok: false, codigo: "VALIDACION_FALLIDA" },
        }))
      : [
          {
            id: `${row.slug}-health`,
            family: "Operación Base",
            humanTitle: `Verificar estado de ${row.name}`,
            codeName: `${row.slug.replace(/-/g, "_")}_status`,
            summary: row.commercial_description,
            nature: "Consulta",
            tier: "Esencial" as const,
            tables: `${row.slug.replace(/-/g, "_")}_items`,
            permission: "Usuario autenticado",
            fields: [
              {
                key: "referencia",
                label: "Identificador de prueba",
                placeholder: "demo-001",
                valid: "demo-001",
                error: "",
              },
            ],
            validHuman: `Módulo ${row.name} operativo en versión ${row.current_version}.`,
            errorHuman:
              "Ingresa un identificador válido para verificar el módulo.",
            validResponse: {
              ok: true,
              modulo: row.slug,
              version: row.current_version,
            },
            errorResponse: { ok: false, codigo: "DATO_REQUERIDO" },
          },
        ];

  const baseTableName = `${row.slug.replace(/-/g, "_")}_records`;

  return {
    id: row.slug,
    slug: row.slug,
    title: row.name,
    shortCode,
    category: DB_CATEGORY_DISPLAY[row.category] ?? row.category,
    dbCategory: row.category,
    version: row.current_version,
    status: row.is_active ? "Activo" : "Inactivo",
    isPersistedInDb: true,
    dotColor:
      row.category === "CORE"
        ? "#0D5C54"
        : row.category === "OPERATIVO"
          ? "#166088"
          : "#832158",
    synergySubtitle: row.commercial_description,
    technicalDescription: row.technical_description,
    sqlFileReference: row.sql_file_reference,
    synergies: [
      {
        color: "#0D5C54",
        title: "Seguridad (SEC)",
        text: "Hereda control de acceso y auditoría por rol desde auth-rbac.",
      },
      {
        color: "#166088",
        title: "Cotizador IA",
        text: "Disponible para presupuestar módulos por niveles Esencial, Control y Pro.",
      },
    ],
    tiers: {
      esencial: {
        label: "Esencial",
        color: "#0D5C54",
        price: esPrice,
        days: 1,
        enabledIds: ["base_core"],
      },
      control: {
        label: "Control",
        color: "#166088",
        price: ctrlPrice,
        days: 2,
        enabledIds: ["base_core", "base_audit"],
      },
      pro: {
        label: "Pro",
        color: "#832158",
        price: proPrice,
        days: 3,
        enabledIds: ["base_core", "base_audit", "base_automation"],
      },
    },
    capabilities: [
      {
        id: "base_core",
        title: "Operación base del módulo",
        desc: row.commercial_description,
        price: esPrice,
        days: 1,
      },
      {
        id: "base_audit",
        title: "Trazabilidad y reportes de control",
        desc: "Historial de cambios y consulta por usuario.",
        price: Math.max(0, ctrlPrice - esPrice),
        days: 1,
      },
      {
        id: "base_automation",
        title: "Automatización e integraciones externas",
        desc: "Reglas avanzadas y exportación estructurada.",
        price: Math.max(0, proPrice - ctrlPrice),
        days: 1,
      },
    ],
    changelog:
      changelogItems.length > 0
        ? changelogItems
        : [
            {
              version: row.current_version,
              date: formatShortDate(row.created_at),
              note: row.commercial_description,
            },
          ],
    functions: defaultFunctions,
    tables: [
      {
        name: baseTableName,
        x: 24,
        y: 24,
        w: 280,
        accent: "#166088",
        desc: row.technical_description,
        rls: "Acceso protegido por políticas de tenant y administrador.",
        columns: [
          { name: "id", type: "uuid", badge: "PK" },
          { name: "created_at", type: "timestamptz", badge: "" },
        ],
        sql: `CREATE TABLE ${baseTableName} (\n  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),\n  created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n);`,
      },
    ],
    relations: [],
  };
}

export function mergeCatalogWithBlueprints(params: {
  catalogRows: ModulesCatalogRow[];
  changelogRows: ModuleChangelogRow[];
  localManifests: readonly ModuleManifest[];
}): {
  modules: LabModuleData[];
  plannedModules: LabPlannedModule[];
} {
  const { catalogRows, changelogRows, localManifests } = params;

  const manifestBySlug = new Map(localManifests.map((m) => [m.slug, m]));
  const changelogBySlug = new Map<string, LabChangelogItem[]>();

  for (const row of changelogRows) {
    const existing = changelogBySlug.get(row.module_slug) ?? [];
    existing.push({
      id: row.id,
      version: row.version,
      date: formatShortDate(row.created_at),
      note: row.description,
      changeType: row.change_type,
      requiresClientMigration: row.requires_client_migration,
    });
    changelogBySlug.set(row.module_slug, existing);
  }

  const resolvedMap = new Map<string, LabModuleData>();

  // 1. Módulos reales persistidos en public.modules_catalog
  for (const row of catalogRows) {
    const blueprint = LAB_MODULE_BLUEPRINTS[row.slug];
    const manifest = manifestBySlug.get(row.slug);
    const dbChangelog = changelogBySlug.get(row.slug) ?? [];

    if (blueprint) {
      resolvedMap.set(row.slug, {
        ...blueprint,
        id: row.slug,
        slug: row.slug,
        title: row.name || blueprint.title,
        dbCategory: row.category,
        category: DB_CATEGORY_DISPLAY[row.category] ?? blueprint.category,
        version: row.current_version,
        status: row.is_active ? "Activo" : "Inactivo",
        isPersistedInDb: true,
        synergySubtitle:
          row.commercial_description || blueprint.synergySubtitle,
        technicalDescription:
          row.technical_description || blueprint.technicalDescription,
        sqlFileReference: row.sql_file_reference ?? blueprint.sqlFileReference,
        changelog:
          dbChangelog.length > 0 ? dbChangelog : blueprint.changelog,
      });
    } else {
      resolvedMap.set(
        row.slug,
        buildGenericModuleFromCatalogRow(row, dbChangelog, manifest)
      );
    }
  }

  // 2. Asegurar manifiestos locales registrados en src/core/registry/module-registry.ts
  for (const manifest of localManifests) {
    if (!resolvedMap.has(manifest.slug)) {
      const blueprint = LAB_MODULE_BLUEPRINTS[manifest.slug];
      if (blueprint) {
        resolvedMap.set(manifest.slug, {
          ...blueprint,
          title: manifest.name,
          version: manifest.version,
          isPersistedInDb: false,
        });
      }
    }
  }

  // Ordenar colocando siempre auth-rbac como módulo activo por defecto
  const modules = Array.from(resolvedMap.values()).sort((a, b) => {
    if (a.slug === "auth-rbac") return -1;
    if (b.slug === "auth-rbac") return 1;
    if (a.isPersistedInDb !== b.isPersistedInDb) {
      return a.isPersistedInDb ? -1 : 1;
    }
    return 0;
  });

  // Excluir de planeados si ya fue registrado como módulo real en modules_catalog
  const activeTitles = new Set(modules.map((m) => m.title.toLowerCase()));
  const plannedModules = INITIAL_PLANNED_MODULES.filter(
    (p) => !activeTitles.has(p.title.toLowerCase())
  );

  return { modules, plannedModules };
}
