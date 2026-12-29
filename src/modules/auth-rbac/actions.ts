"use server";

import { revalidatePath } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "./config";
import { PASSKEY_AMR_COOKIE } from "./server/webauthn-helpers";
import {
  SupabaseAuthAdapter,
  extractServerRequestMeta,
} from "./adapters/supabase.adapter";
import {
  changePasswordSchema,
  completePasswordResetSchema,
  finalizePasskeyEnrollmentSchema,
  loginWithPasswordSchema,
  requestCascadeRecoverySchema,
  sendPasswordRecoveryEmailSchema,
  updateSecurityProfileSchema,
  verifyMfaSchema,
  type ChangePasswordInput,
  type CompletePasswordResetInput,
  type FinalizePasskeyEnrollmentInput,
  type LoginWithPasswordInput,
  type RequestCascadeRecoveryInput,
  type SendPasswordRecoveryEmailInput,
  type UpdateSecurityProfileInput,
  type VerifyMfaInput,
} from "./domain/schemas";
import type {
  AuthRecoveryRequest,
  AuthUserPermissionSummary,
  AuthUserProfile,
  AuthWebAuthnCredential,
  MfaTotpEnrollment,
  SecurityDashboardData,
  SignInResult,
} from "./domain/types";

const idParamSchema = z.string().trim().min(1, "Identificador obligatorio.");

function createAuthAdapter() {
  return new SupabaseAuthAdapter();
}

export async function loginAction(
  input: LoginWithPasswordInput
): Promise<SignInResult> {
  const parsed = loginWithPasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ?? "Formato de credenciales inválido.",
    };
  }

  try {
    const cookieStore = await cookies();
    cookieStore.delete(PASSKEY_AMR_COOKIE);
  } catch {
    // Ignorar si cookies() no es modificable en el contexto actual.
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  return adapter.signInWithPassword(
    parsed.data.identifier,
    parsed.data.password,
    meta
  );
}

export async function verifyMfaAction(
  input: VerifyMfaInput
): Promise<{ success: true } | { success: false; error: string }> {
  const parsed = verifyMfaSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ?? "Código de verificación inválido.",
    };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const result = await adapter.verifyTotpMfa(
    parsed.data.factorId,
    parsed.data.code,
    meta
  );

  if (!result.success) {
    return {
      success: false,
      error: result.error ?? "No se pudo verificar el código 2FA.",
    };
  }

  revalidatePath("/");
  revalidatePath("/security");
  return { success: true };
}

export async function enrollMfaAction(
  friendlyName?: string
): Promise<
  | { success: true; enrollment: MfaTotpEnrollment }
  | { success: false; error: string }
> {
  const adapter = createAuthAdapter();
  const { data, error } = await adapter.enrollTotpMfa(friendlyName);

  if (error || !data) {
    return {
      success: false,
      error: error ?? "No se pudo iniciar el enrolamiento TOTP.",
    };
  }

  return { success: true, enrollment: data };
}

export async function confirmMfaEnrollmentAction(
  input: VerifyMfaInput
): Promise<{ success: true } | { success: false; error: string }> {
  const parsed = verifyMfaSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Ingresa el código de 6 dígitos generado por Google Authenticator.",
    };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const result = await adapter.verifyTotpMfa(
    parsed.data.factorId,
    parsed.data.code,
    meta
  );

  if (!result.success) {
    return {
      success: false,
      error: result.error ?? "Código incorrecto. Escanea el QR e intenta de nuevo.",
    };
  }

  revalidatePath("/security");
  revalidatePath("/");
  return { success: true };
}

export async function disableMfaAction(
  factorId: string,
  totpCode?: string
): Promise<
  | { success: true }
  | { success: false; requiresAal2?: boolean; error?: string }
> {
  const parsedId = idParamSchema.safeParse(factorId);
  if (!parsedId.success) {
    return { success: false, error: "Identificador de factor 2FA inválido." };
  }

  const cleanCode = totpCode?.replace(/\D/g, "").trim() || undefined;
  if (cleanCode !== undefined && !/^\d{6}$/.test(cleanCode)) {
    return {
      success: false,
      requiresAal2: true,
      error: "Ingresa un código numérico de 6 dígitos.",
    };
  }

  const adapter = createAuthAdapter();
  const result = await adapter.unenrollMfa(parsedId.data, cleanCode);

  if (!result.success) {
    return {
      success: false,
      requiresAal2: result.requiresAal2,
      error: result.requiresAal2
        ? result.error
        : (result.error ?? "No se pudo desactivar el factor 2FA."),
    };
  }

  revalidatePath("/security");
  revalidatePath("/dashboard");
  revalidatePath("/");
  return { success: true };
}

export async function changePasswordAction(
  input: ChangePasswordInput
): Promise<{ success: true } | { success: false; error: string }> {
  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los requisitos de la nueva contraseña.",
    };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const result = await adapter.changePassword(
    parsed.data.currentPassword,
    parsed.data.newPassword,
    meta
  );

  if (!result.success) {
    return {
      success: false,
      error: result.error ?? "No se pudo cambiar la contraseña.",
    };
  }

  revalidatePath("/security");
  return { success: true };
}

export async function updateSecurityProfileAction(
  input: UpdateSecurityProfileInput
): Promise<
  | { success: true; profile: AuthUserProfile }
  | { success: false; error: string }
> {
  const parsed = updateSecurityProfileSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa los datos del perfil de seguridad.",
    };
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sesión expirada. Inicia sesión nuevamente." };
  }

  const adapter = createAuthAdapter();
  const result = await adapter.updateSecurityProfile(user.id, parsed.data);

  if (result.error || !result.data) {
    return {
      success: false,
      error: result.error ?? "No se pudo actualizar el perfil de seguridad.",
    };
  }

  revalidatePath("/security");
  return { success: true, profile: result.data };
}

export async function revokeSessionAction(
  sessionId: string
): Promise<{ success: true } | { success: false; error: string }> {
  const parsedId = idParamSchema.safeParse(sessionId);
  if (!parsedId.success) {
    return { success: false, error: "Identificador de sesión inválido." };
  }

  const adapter = createAuthAdapter();
  const result = await adapter.revokeSession(parsedId.data);

  if (!result.success) {
    return {
      success: false,
      error: result.error ?? "No se pudo cerrar la sesión remota.",
    };
  }

  revalidatePath("/security");
  return { success: true };
}

export async function revokeOtherSessionsAction(): Promise<
  | { success: true; revokedCount: number }
  | { success: false; error: string }
> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sesión no válida." };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const currentFingerprint = await adapter.touchActiveSession(user.id, meta);
  const result = await adapter.revokeAllOtherSessions(
    user.id,
    currentFingerprint
  );

  if (!result.success) {
    return {
      success: false,
      error: result.error ?? "No se pudieron cerrar las demás sesiones.",
    };
  }

  revalidatePath("/security");
  return { success: true, revokedCount: result.revokedCount };
}

export async function requestRecoveryAction(
  input: RequestCascadeRecoveryInput
): Promise<
  | { success: true; request: AuthRecoveryRequest }
  | { success: false; error: string }
> {
  const parsed = requestCascadeRecoverySchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Datos de solicitud de recuperación inválidos.",
    };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const result = await adapter.requestRecovery(parsed.data, meta);

  if (result.error || !result.data) {
    return {
      success: false,
      error: result.error ?? "No se pudo procesar la recuperación.",
    };
  }

  return { success: true, request: result.data };
}

export async function approveRecoveryAction(
  requestId: string
): Promise<{ success: true } | { success: false; error: string }> {
  const parsedId = idParamSchema.safeParse(requestId);
  if (!parsedId.success) {
    return { success: false, error: "Identificador de solicitud inválido." };
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Sesión administrativa requerida." };
  }

  const adapter = createAuthAdapter();
  const result = await adapter.approveRecoveryRequest(parsedId.data, user.id);

  if (!result.success) {
    return {
      success: false,
      error: result.error ?? "No se pudo aprobar la solicitud.",
    };
  }

  revalidatePath("/security");
  return { success: true };
}

export async function getSecurityDashboardDataAction(): Promise<
  | { success: true; data: SecurityDashboardData }
  | { success: false; error: string }
> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { success: false, error: "No existe una sesión autenticada." };
  }

  if (
    AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
    (!AUTH_CONFIG.allowedAdminUid || user.id !== AUTH_CONFIG.allowedAdminUid)
  ) {
    return { success: false, error: "Identidad no autorizada." };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const currentFingerprint = await adapter.touchActiveSession(user.id, meta);

  const [
    aalResponse,
    profile,
    mfaFactors,
    passkeys,
    activeSessions,
    loginLogs,
  ] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    adapter.getSecurityProfile(user.id),
    adapter.listMfaFactors(),
    adapter.listPasskeyRecords(user.id),
    adapter.getActiveSessions(user.id, currentFingerprint),
    adapter.getLoginLogs(user.id, 20),
  ]);

  return {
    success: true,
    data: {
      userId: user.id,
      email: user.email ?? null,
      currentAal: (aalResponse.data?.currentLevel ?? "aal1").toUpperCase(),
      nextAal: (aalResponse.data?.nextLevel ?? "aal1").toUpperCase(),
      profile,
      mfaFactors,
      passkeys,
      activeSessions,
      loginLogs,
    },
  };
}

export async function getUserRolesAndPermissionsAction(
  tenantId?: string
): Promise<
  | { success: true; roles: AuthUserPermissionSummary[] }
  | { success: false; error: string }
> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { success: false, error: "No existe una sesión autenticada." };
  }

  if (
    AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
    (!AUTH_CONFIG.allowedAdminUid || user.id !== AUTH_CONFIG.allowedAdminUid)
  ) {
    return { success: false, error: "Identidad no autorizada." };
  }

  const adapter = createAuthAdapter();
  const roles = await adapter.getUserRolesAndPermissions(user.id, tenantId);

  return { success: true, roles };
}

async function resolveAppOrigin(): Promise<string> {
  try {
    const hdrs = await headers();
    const originHeader = hdrs.get("origin");
    if (originHeader) {
      return originHeader.replace(/\/$/, "");
    }

    const host = hdrs.get("x-forwarded-host") ?? hdrs.get("host");
    if (host) {
      const protocol =
        hdrs.get("x-forwarded-proto") ??
        (host.startsWith("localhost") || host.startsWith("127.0.0.1")
          ? "http"
          : "https");
      return `${protocol}://${host}`;
    }
  } catch {
    // Fallback abajo si headers() no está disponible.
  }

  return (
    process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ??
    "http://localhost:3000"
  );
}

export async function sendPasswordRecoveryEmailAction(
  emailOrInput: string | SendPasswordRecoveryEmailInput
): Promise<{ success: true } | { success: false; error: string }> {
  const payload =
    typeof emailOrInput === "string"
      ? { email: emailOrInput }
      : emailOrInput;

  const parsed = sendPasswordRecoveryEmailSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Ingresa un correo electrónico válido.",
    };
  }

  const origin = await resolveAppOrigin();
  const redirectTo = `${origin}/auth/callback?next=/login/reset-password`;

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const result = await adapter.sendPasswordRecoveryEmail(
    parsed.data.email,
    redirectTo,
    meta
  );

  if (!result.success) {
    return {
      success: false,
      error:
        result.error ??
        "No se pudo enviar el enlace de recuperación por correo.",
    };
  }

  return { success: true };
}

export async function completePasswordResetAction(
  passwordOrInput: string | CompletePasswordResetInput
): Promise<{ success: true } | { success: false; error: string }> {
  const payload =
    typeof passwordOrInput === "string"
      ? { newPassword: passwordOrInput }
      : passwordOrInput;

  const parsed = completePasswordResetSchema.safeParse(payload);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Revisa que la nueva contraseña cumpla con los requisitos.",
    };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const result = await adapter.completePasswordReset(
    parsed.data.newPassword,
    meta
  );

  if (!result.success) {
    return {
      success: false,
      error:
        result.error ?? "No se pudo completar el restablecimiento de clave.",
    };
  }

  revalidatePath("/");
  revalidatePath("/security");
  return { success: true };
}

export async function finalizePasskeyEnrollmentAction(
  input: FinalizePasskeyEnrollmentInput
): Promise<
  | { success: true; credential: AuthWebAuthnCredential }
  | { success: false; error: string }
> {
  const parsed = finalizePasskeyEnrollmentSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      error:
        parsed.error.issues[0]?.message ??
        "Datos de registro de Passkey inválidos.",
    };
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return {
      success: false,
      error: "Debes mantener una sesión activa para vincular un Passkey.",
    };
  }

  if (
    AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
    (!AUTH_CONFIG.allowedAdminUid || user.id !== AUTH_CONFIG.allowedAdminUid)
  ) {
    return { success: false, error: "Identidad no autorizada." };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();
  const result = await adapter.registerPasskeyRecord(
    user.id,
    parsed.data,
    meta
  );

  if (result.error || !result.data) {
    return {
      success: false,
      error: result.error ?? "No se pudo guardar el Passkey vinculado.",
    };
  }

  revalidatePath("/security");
  return { success: true, credential: result.data };
}

export async function finalizePasskeyLoginAction(): Promise<
  { success: true } | { success: false; error: string }
> {
  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();

  if (userError || !user) {
    await adapter.logPasskeyLoginAttempt(
      null,
      "passkey",
      "FAILED",
      meta,
      userError?.message ?? "Sesión WebAuthn no encontrada"
    );
    return {
      success: false,
      error: "No se pudo verificar la sesión generada por el Passkey.",
    };
  }

  if (
    AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
    (!AUTH_CONFIG.allowedAdminUid || user.id !== AUTH_CONFIG.allowedAdminUid)
  ) {
    await adapter.logPasskeyLoginAttempt(
      user.id,
      user.email ?? user.id,
      "UNAUTHORIZED_UID",
      meta,
      "Identidad fuera de política STRICT_SINGLE_ADMIN"
    );
    await supabase.auth.signOut();

    return {
      success: false,
      error:
        "Acceso denegado: este usuario no está autorizado para el Plano de Control.",
    };
  }

  await adapter.touchActiveSession(user.id, meta);
  await adapter.logPasskeyLoginAttempt(
    user.id,
    user.email ?? user.id,
    "SUCCESS",
    meta
  );

  revalidatePath("/");
  revalidatePath("/security");
  return { success: true };
}

export async function deletePasskeyAction(
  recordId: string
): Promise<{ success: true } | { success: false; error: string }> {
  const parsedId = idParamSchema.safeParse(recordId);
  if (!parsedId.success) {
    return { success: false, error: "Identificador de Passkey inválido." };
  }

  const supabase = await createServerSupabase();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  if (userError || !user) {
    return { success: false, error: "No existe una sesión autenticada." };
  }

  if (
    AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
    (!AUTH_CONFIG.allowedAdminUid || user.id !== AUTH_CONFIG.allowedAdminUid)
  ) {
    return { success: false, error: "Identidad no autorizada." };
  }

  const adapter = createAuthAdapter();
  const meta = await extractServerRequestMeta();

  const removeResult = await adapter.removePasskeyRecord(
    user.id,
    parsedId.data,
    meta
  );

  if (!removeResult.success) {
    return {
      success: false,
      error: removeResult.error ?? "No se pudo eliminar el registro Passkey.",
    };
  }

  revalidatePath("/security");
  return { success: true };
}

export async function logoutAction(): Promise<never> {
  try {
    const cookieStore = await cookies();
    cookieStore.delete(PASSKEY_AMR_COOKIE);
  } catch {
    // Ignorar si no es modificable.
  }
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect("/login");
}
