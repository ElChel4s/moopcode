import crypto from "node:crypto";
import { headers } from "next/headers";
import { createClient as createStatelessSupabaseClient } from "@supabase/supabase-js";
import { createAdminSupabase } from "@/core/supabase/admin";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "../config";
import type { IAuthProvider } from "../domain/ports";
import type {
  RequestCascadeRecoveryInput,
  UpdateSecurityProfileParsed,
} from "../domain/schemas";
import type {
  AuthActiveSession,
  AuthLogStatus,
  AuthLoginMethod,
  AuthRecoveryRequest,
  AuthRequestMeta,
  AuthRole,
  AuthSecurityLog,
  AuthUserPermissionSummary,
  AuthUserProfile,
  AuthWebAuthnCredential,
  MfaFactorSummary,
  MfaTotpEnrollment,
  SignInResult,
} from "../domain/types";

function parseDeviceLabel(userAgent: string | null): string {
  if (!userAgent) {
    return "Dispositivo no identificado";
  }

  let os = "Sistema";
  if (/Windows/i.test(userAgent)) os = "Windows";
  else if (/Macintosh|Mac OS X/i.test(userAgent)) os = "macOS";
  else if (/iPhone|iPad|iPod/i.test(userAgent)) os = "iOS";
  else if (/Android/i.test(userAgent)) os = "Android";
  else if (/Linux/i.test(userAgent)) os = "Linux";

  let browser = "Navegador";
  if (/Edg\//i.test(userAgent)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(userAgent)) browser = "Opera";
  else if (/Firefox\//i.test(userAgent)) browser = "Firefox";
  else if (/Chrome\//i.test(userAgent)) browser = "Chrome";
  else if (/Safari\//i.test(userAgent)) browser = "Safari";

  return `${os} · ${browser}`;
}

export function buildSessionFingerprint(
  userId: string,
  meta: AuthRequestMeta
): string {
  const raw = `${userId}::${meta.userAgent ?? "unknown-ua"}::${
    meta.ipAddress ?? "unknown-ip"
  }`;
  return crypto.createHash("sha256").update(raw).digest("hex").slice(0, 32);
}

export async function extractServerRequestMeta(): Promise<AuthRequestMeta> {
  try {
    const hdrs = await headers();
    const forwardedFor = hdrs.get("x-forwarded-for");
    const ipAddress =
      forwardedFor?.split(",")[0]?.trim() ?? hdrs.get("x-real-ip") ?? null;
    const userAgent = hdrs.get("user-agent") ?? null;
    return { ipAddress, userAgent };
  } catch {
    return { ipAddress: null, userAgent: null };
  }
}

function createDefaultProfile(
  userId: string,
  email: string | null = null
): AuthUserProfile {
  const nowIso = new Date().toISOString();
  return {
    user_id: userId,
    email,
    username: null,
    secondary_email: null,
    primary_phone: null,
    secondary_phone: null,
    preferred_mfa_channel: "TOTP_APP",
    quick_pin_hash: null,
    recovery_pin_hash: null,
    backup_codes_hashes: [],
    must_change_password: false,
    failed_attempts_count: 0,
    locked_until: null,
    created_at: nowIso,
    updated_at: nowIso,
  };
}

const PRE_SESSION_LOG_STATUSES: ReadonlySet<AuthLogStatus> = new Set([
  "FAILED",
  "LOCKED",
  "UNAUTHORIZED_UID",
]);

function extractPermissionKey(row: Record<string, unknown>): string | null {
  const candidates = [
    row.permission,
    row.permission_key,
    row.permission_code,
    row.permission_slug,
    row.slug,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim().length > 0) {
      return candidate.trim();
    }
  }
  return null;
}

export class SupabaseAuthAdapter implements IAuthProvider {
  private async recordLoginLog(entry: {
    userId: string | null;
    identifier: string;
    loginMethod: AuthLoginMethod;
    status: AuthLogStatus;
    meta?: AuthRequestMeta;
    failureReason?: string | null;
  }): Promise<void> {
    try {
      const requiresAdminClient =
        !entry.userId || PRE_SESSION_LOG_STATUSES.has(entry.status);
      const client = requiresAdminClient
        ? createAdminSupabase()
        : await createServerSupabase();
      const resolvedMeta = entry.meta ?? (await extractServerRequestMeta());

      await client.from("auth_login_logs").insert({
        user_id: entry.userId,
        identifier: entry.identifier,
        login_method: entry.loginMethod,
        status: entry.status,
        ip_address: resolvedMeta.ipAddress,
        user_agent: resolvedMeta.userAgent,
        failure_reason: entry.failureReason ?? null,
      });
    } catch {
      // No interrumpir el flujo crítico si la tabla aún no fue migrada.
    }
  }

  public async touchActiveSession(
    userId: string,
    meta?: AuthRequestMeta
  ): Promise<string> {
    const resolvedMeta = meta ?? (await extractServerRequestMeta());
    const fingerprint =
      resolvedMeta.sessionFingerprint ??
      buildSessionFingerprint(userId, resolvedMeta);

    try {
      const supabase = await createServerSupabase();
      const now = new Date();
      const expiresAt = new Date(
        now.getTime() + AUTH_CONFIG.sessionPolicy.idleTimeoutMinutes * 60_000
      ).toISOString();

      await supabase.from("auth_active_sessions").upsert(
        {
          user_id: userId,
          session_fingerprint: fingerprint,
          device_label: parseDeviceLabel(resolvedMeta.userAgent),
          ip_address: resolvedMeta.ipAddress,
          user_agent: resolvedMeta.userAgent,
          last_active_at: now.toISOString(),
          expires_at: expiresAt,
          is_revoked: false,
          revoked_at: null,
        },
        {
          onConflict: "user_id,session_fingerprint",
        }
      );
    } catch {
      // Tolerante si la migración SQL está pendiente.
    }

    return fingerprint;
  }

  private async resolveIdentifierToEmail(identifier: string): Promise<{
    email: string;
    loginMethod: AuthLoginMethod;
  }> {
    const clean = identifier.trim();
    if (clean.includes("@")) {
      return { email: clean.toLowerCase(), loginMethod: "EMAIL_PASSWORD" };
    }

    const adminSupabase = createAdminSupabase();

    try {
      const { data: rpcEmail } = await adminSupabase.rpc(
        "resolve_auth_username_email",
        {
          p_username: clean,
        }
      );

      if (typeof rpcEmail === "string" && rpcEmail.includes("@")) {
        return { email: rpcEmail.toLowerCase(), loginMethod: "USERNAME_PASSWORD" };
      }
    } catch {
      // Fallback directo si la función RPC aún no está instalada.
    }

    try {
      const { data: profileRow } = await adminSupabase
        .from("auth_user_security_profiles")
        .select("email")
        .ilike("username", clean)
        .maybeSingle();

      if (profileRow?.email && typeof profileRow.email === "string") {
        return {
          email: profileRow.email.toLowerCase(),
          loginMethod: "USERNAME_PASSWORD",
        };
      }
    } catch {
      // Fallback al dominio interno configurado.
    }

    return {
      email: `${clean.toLowerCase()}@${AUTH_CONFIG.usernameAliasDomain}`,
      loginMethod: "USERNAME_PASSWORD",
    };
  }

  private isUserAuthorizedByDeploymentPolicy(userId: string): boolean {
    if (AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN") {
      return Boolean(
        AUTH_CONFIG.allowedAdminUid && userId === AUTH_CONFIG.allowedAdminUid
      );
    }
    return true;
  }

  async signInWithPassword(
    identifier: string,
    password: string,
    meta?: AuthRequestMeta
  ): Promise<SignInResult> {
    const resolvedMeta = meta ?? (await extractServerRequestMeta());

    if (
      AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
      !AUTH_CONFIG.allowedAdminUid
    ) {
      return {
        success: false,
        error: "Error de configuración: MOOPCODE_ADMIN_UID no está definido.",
      };
    }

    const { email, loginMethod } =
      await this.resolveIdentifierToEmail(identifier);

    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error || !data.user) {
      await this.recordLoginLog({
        userId: null,
        identifier,
        loginMethod,
        status: "FAILED",
        meta: resolvedMeta,
        failureReason: error?.message ?? "Credenciales inválidas",
      });

      return {
        success: false,
        error: "Credenciales inválidas o cuenta no reconocida.",
      };
    }

    const user = data.user;

    if (!this.isUserAuthorizedByDeploymentPolicy(user.id)) {
      await this.recordLoginLog({
        userId: user.id,
        identifier,
        loginMethod,
        status: "UNAUTHORIZED_UID",
        meta: resolvedMeta,
        failureReason: "Identidad fuera de política STRICT_SINGLE_ADMIN",
      });
      await supabase.auth.signOut();

      return {
        success: false,
        error:
          "Acceso denegado: este usuario no está autorizado para el Plano de Control.",
      };
    }

    // Verificar bloqueo temporal y sincronizar correo base en el perfil
    let mustChangePassword = false;
    try {
      const { data: existingProfile } = await supabase
        .from("auth_user_security_profiles")
        .select("locked_until, must_change_password")
        .eq("user_id", user.id)
        .maybeSingle();

      if (existingProfile?.locked_until) {
        const lockedDate = new Date(existingProfile.locked_until);
        if (lockedDate.getTime() > Date.now()) {
          await this.recordLoginLog({
            userId: user.id,
            identifier,
            loginMethod,
            status: "LOCKED",
            meta: resolvedMeta,
            failureReason: `Cuenta bloqueada hasta ${existingProfile.locked_until}`,
          });
          await supabase.auth.signOut();

          return {
            success: false,
            error:
              "La cuenta se encuentra bloqueada temporalmente por seguridad.",
            lockedUntil: existingProfile.locked_until,
          };
        }
      }

      mustChangePassword = Boolean(existingProfile?.must_change_password);

      await supabase.from("auth_user_security_profiles").upsert(
        {
          user_id: user.id,
          email: user.email ?? email,
          failed_attempts_count: 0,
          locked_until: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    } catch {
      // Continuar si la tabla de perfil aún no fue migrada.
    }

    if (AUTH_CONFIG.mfaPolicy !== "DISABLED") {
      const { data: factorsData, error: factorsError } =
        await supabase.auth.mfa.listFactors();

      if (factorsError) {
        await supabase.auth.signOut();
        return {
          success: false,
          error: "No se pudieron consultar los factores MFA de la cuenta.",
        };
      }

      const verifiedTotp =
        factorsData.totp.find((factor) => factor.status === "verified") ??
        factorsData.all.find(
          (factor) =>
            factor.factor_type === "totp" && factor.status === "verified"
        );

      if (verifiedTotp) {
        await this.recordLoginLog({
          userId: user.id,
          identifier,
          loginMethod,
          status: "MFA_REQUIRED",
          meta: resolvedMeta,
        });

        return {
          success: true,
          userId: user.id,
          email: user.email ?? null,
          requiresMfa: true,
          factorId: verifiedTotp.id,
        };
      }
    }

    await this.touchActiveSession(user.id, resolvedMeta);
    await this.recordLoginLog({
      userId: user.id,
      identifier,
      loginMethod,
      status: "SUCCESS",
      meta: resolvedMeta,
    });

    return {
      success: true,
      userId: user.id,
      email: user.email ?? null,
      requiresMfa: false,
      mustChangePassword,
    };
  }

  async signInWithGoogle(
    redirectTo: string
  ): Promise<{ url: string | null; error?: string }> {
    if (!AUTH_CONFIG.loginMethods.includes("GOOGLE_OAUTH")) {
      return {
        url: null,
        error: "El acceso mediante Google OAuth no está habilitado en esta instancia.",
      };
    }

    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });

    if (error || !data.url) {
      return {
        url: null,
        error: error?.message ?? "No se pudo iniciar el flujo OAuth.",
      };
    }

    return { url: data.url };
  }

  async enrollTotpMfa(
    friendlyName = "MoopCode Authenticator"
  ): Promise<{ data: MfaTotpEnrollment | null; error?: string }> {
    const supabase = await createServerSupabase();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user || !this.isUserAuthorizedByDeploymentPolicy(user.id)) {
      return { data: null, error: "Sesión no autorizada para enrolar 2FA." };
    }

    // Limpiar factores TOTP previos sin verificar para evitar colisiones de nombre
    const { data: existingFactors } = await supabase.auth.mfa.listFactors();
    if (existingFactors?.all) {
      const staleUnverified = existingFactors.all.filter(
        (factor) =>
          factor.factor_type === "totp" && factor.status === "unverified"
      );
      for (const stale of staleUnverified) {
        await supabase.auth.mfa.unenroll({ factorId: stale.id });
      }
    }

    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName,
    });

    if (error || !data) {
      return {
        data: null,
        error: error?.message ?? "No se pudo generar el código QR TOTP.",
      };
    }

    return {
      data: {
        factorId: data.id,
        qrCodeSvg: data.totp.qr_code,
        secret: data.totp.secret,
        uri: data.totp.uri,
      },
    };
  }

  async verifyTotpMfa(
    factorId: string,
    code: string,
    meta?: AuthRequestMeta
  ): Promise<{ success: boolean; error?: string }> {
    const resolvedMeta = meta ?? (await extractServerRequestMeta());
    const supabase = await createServerSupabase();

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user || !this.isUserAuthorizedByDeploymentPolicy(user.id)) {
      await supabase.auth.signOut();
      return {
        success: false,
        error: "Sesión inválida o no autorizada para completar 2FA.",
      };
    }

    const { data: challengeData, error: challengeError } =
      await supabase.auth.mfa.challenge({ factorId });

    if (challengeError || !challengeData?.id) {
      return {
        success: false,
        error:
          challengeError?.message ?? "No se pudo iniciar el desafío TOTP.",
      };
    }

    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId,
      challengeId: challengeData.id,
      code,
    });

    if (verifyError) {
      await this.recordLoginLog({
        userId: user.id,
        identifier: user.email ?? user.id,
        loginMethod: "EMAIL_PASSWORD",
        status: "MFA_FAILED",
        meta: resolvedMeta,
        failureReason: verifyError.message,
      });

      return {
        success: false,
        error: "El código ingresado es incorrecto o ha expirado.",
      };
    }

    await this.touchActiveSession(user.id, resolvedMeta);
    await this.recordLoginLog({
      userId: user.id,
      identifier: user.email ?? user.id,
      loginMethod: "EMAIL_PASSWORD",
      status: "MFA_VERIFIED",
      meta: resolvedMeta,
    });

    return { success: true };
  }

  async unenrollMfa(
    factorId: string,
    totpCode?: string
  ): Promise<{ success: boolean; requiresAal2?: boolean; error?: string }> {
    const supabase = await createServerSupabase();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user || !this.isUserAuthorizedByDeploymentPolicy(user.id)) {
      return { success: false, error: "Sesión no autorizada." };
    }

    const { data: aalData } =
      await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const currentLevel = aalData?.currentLevel ?? "aal1";

    if (currentLevel !== "aal2") {
      const normalizedCode = (totpCode ?? "").replace(/\D/g, "");
      if (normalizedCode.length !== 6) {
        return {
          success: false,
          requiresAal2: true,
        };
      }

      const { error: verifyError } =
        await supabase.auth.mfa.challengeAndVerify({
          factorId,
          code: normalizedCode,
        });

      if (verifyError) {
        return {
          success: false,
          requiresAal2: true,
          error: "Código incorrecto o expirado. Inténtalo de nuevo.",
        };
      }
    }

    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) {
      const lowerMsg = (error.message || "").toLowerCase();
      if (lowerMsg.includes("aal2") && !totpCode) {
        return {
          success: false,
          requiresAal2: true,
        };
      }
      return {
        success: false,
        error: error.message || "No se pudo desactivar el factor 2FA.",
      };
    }

    return { success: true };
  }

  async listMfaFactors(): Promise<MfaFactorSummary[]> {
    const supabase = await createServerSupabase();
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error || !data) {
      return [];
    }

    return data.all
      .filter(
        (factor): factor is typeof factor & {
          factor_type: "totp" | "phone" | "webauthn";
        } =>
          factor.factor_type === "totp" ||
          factor.factor_type === "phone" ||
          factor.factor_type === "webauthn"
      )
      .map((factor) => ({
        id: factor.id,
        friendlyName: factor.friendly_name ?? null,
        factorType: factor.factor_type,
        status: factor.status,
        createdAt: factor.created_at,
      }));
  }

  async changePassword(
    currentPassword: string,
    newPassword: string,
    meta?: AuthRequestMeta
  ): Promise<{ success: boolean; error?: string }> {
    const resolvedMeta = meta ?? (await extractServerRequestMeta());
    const supabase = await createServerSupabase();

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (
      userError ||
      !user ||
      !user.email ||
      !this.isUserAuthorizedByDeploymentPolicy(user.id)
    ) {
      return {
        success: false,
        error: "Sesión no válida para actualizar la contraseña.",
      };
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabasePublishableKey =
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    if (!supabaseUrl || !supabasePublishableKey) {
      return {
        success: false,
        error: "Configuración de Supabase incompleta en el servidor.",
      };
    }

    // Cliente sin cookies para verificar contraseña actual sin degradar la sesión AAL2 activa
    const verifierClient = createStatelessSupabaseClient(
      supabaseUrl,
      supabasePublishableKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      }
    );

    const { error: checkError } = await verifierClient.auth.signInWithPassword({
      email: user.email,
      password: currentPassword,
    });
    await verifierClient.auth.signOut({ scope: "local" });

    if (checkError) {
      return {
        success: false,
        error: "La contraseña actual ingresada no es correcta.",
      };
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (updateError) {
      return {
        success: false,
        error:
          updateError.message || "No se pudo actualizar la nueva contraseña.",
      };
    }

    try {
      await supabase.from("auth_user_security_profiles").upsert(
        {
          user_id: user.id,
          email: user.email,
          must_change_password: false,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    } catch {
      // Ignorar si la tabla aún no fue migrada.
    }

    await this.recordLoginLog({
      userId: user.id,
      identifier: user.email,
      loginMethod: "EMAIL_PASSWORD",
      status: "PASSWORD_CHANGED",
      meta: resolvedMeta,
    });

    return { success: true };
  }

  async getSecurityProfile(userId: string): Promise<AuthUserProfile> {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    const fallbackEmail = user?.id === userId ? (user.email ?? null) : null;

    try {
      const { data, error } = await supabase
        .from("auth_user_security_profiles")
        .select(
          "user_id, email, username, secondary_email, primary_phone, secondary_phone, preferred_mfa_channel, quick_pin_hash, recovery_pin_hash, backup_codes_hashes, must_change_password, failed_attempts_count, locked_until, created_at, updated_at"
        )
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {
        return createDefaultProfile(userId, fallbackEmail);
      }

      let profileRow = data;

      if (!profileRow) {
        const { data: createdRow, error: upsertError } = await supabase
          .from("auth_user_security_profiles")
          .upsert(
            {
              user_id: userId,
              email: fallbackEmail,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "user_id" }
          )
          .select(
            "user_id, email, username, secondary_email, primary_phone, secondary_phone, preferred_mfa_channel, quick_pin_hash, recovery_pin_hash, backup_codes_hashes, must_change_password, failed_attempts_count, locked_until, created_at, updated_at"
          )
          .single();

        if (upsertError || !createdRow) {
          return createDefaultProfile(userId, fallbackEmail);
        }
        profileRow = createdRow;
      }

      return {
        user_id: profileRow.user_id,
        email: profileRow.email ?? fallbackEmail,
        username: profileRow.username ?? null,
        secondary_email: profileRow.secondary_email ?? null,
        primary_phone: profileRow.primary_phone ?? null,
        secondary_phone: profileRow.secondary_phone ?? null,
        preferred_mfa_channel: profileRow.preferred_mfa_channel ?? "TOTP_APP",
        quick_pin_hash: profileRow.quick_pin_hash ?? null,
        recovery_pin_hash: profileRow.recovery_pin_hash ?? null,
        backup_codes_hashes: Array.isArray(profileRow.backup_codes_hashes)
          ? profileRow.backup_codes_hashes.filter(
              (item): item is string => typeof item === "string"
            )
          : [],
        must_change_password: Boolean(profileRow.must_change_password),
        failed_attempts_count: Number(profileRow.failed_attempts_count ?? 0),
        locked_until: profileRow.locked_until ?? null,
        created_at: profileRow.created_at,
        updated_at: profileRow.updated_at,
      };
    } catch {
      return createDefaultProfile(userId, fallbackEmail);
    }
  }

  async updateSecurityProfile(
    userId: string,
    data: UpdateSecurityProfileParsed
  ): Promise<{ data: AuthUserProfile | null; error?: string }> {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user || user.id !== userId || !this.isUserAuthorizedByDeploymentPolicy(user.id)) {
      return { data: null, error: "No autorizado para editar este perfil." };
    }

    const nowIso = new Date().toISOString();

    const { data: saved, error } = await supabase
      .from("auth_user_security_profiles")
      .upsert(
        {
          user_id: userId,
          email: user.email ?? null,
          username: data.username,
          secondary_email: data.secondary_email,
          primary_phone: data.primary_phone,
          secondary_phone: data.secondary_phone,
          preferred_mfa_channel: data.preferred_mfa_channel,
          updated_at: nowIso,
        },
        { onConflict: "user_id" }
      )
      .select(
        "user_id, email, username, secondary_email, primary_phone, secondary_phone, preferred_mfa_channel, quick_pin_hash, recovery_pin_hash, backup_codes_hashes, must_change_password, failed_attempts_count, locked_until, created_at, updated_at"
      )
      .single();

    if (error || !saved) {
      if (error?.code === "23505") {
        return {
          data: null,
          error: "El nombre de usuario elegido ya está en uso.",
        };
      }
      return {
        data: null,
        error:
          error?.message ??
          "No se pudo guardar el perfil de seguridad. Verifica que la migración SQL esté aplicada.",
      };
    }

    return {
      data: {
        user_id: saved.user_id,
        email: saved.email ?? user.email ?? null,
        username: saved.username ?? null,
        secondary_email: saved.secondary_email ?? null,
        primary_phone: saved.primary_phone ?? null,
        secondary_phone: saved.secondary_phone ?? null,
        preferred_mfa_channel: saved.preferred_mfa_channel,
        quick_pin_hash: saved.quick_pin_hash ?? null,
        recovery_pin_hash: saved.recovery_pin_hash ?? null,
        backup_codes_hashes: Array.isArray(saved.backup_codes_hashes)
          ? saved.backup_codes_hashes.filter(
              (item): item is string => typeof item === "string"
            )
          : [],
        must_change_password: Boolean(saved.must_change_password),
        failed_attempts_count: Number(saved.failed_attempts_count ?? 0),
        locked_until: saved.locked_until ?? null,
        created_at: saved.created_at,
        updated_at: saved.updated_at,
      },
    };
  }

  async getActiveSessions(
    userId: string,
    currentFingerprint?: string
  ): Promise<AuthActiveSession[]> {
    const supabase = await createServerSupabase();

    try {
      const { data, error } = await supabase
        .from("auth_active_sessions")
        .select(
          "id, user_id, session_fingerprint, device_label, ip_address, user_agent, last_active_at, expires_at, is_revoked, revoked_at, created_at"
        )
        .eq("user_id", userId)
        .eq("is_revoked", false)
        .order("last_active_at", { ascending: false })
        .limit(15);

      if (error || !data) {
        return [];
      }

      return data.map((row) => ({
        id: row.id,
        user_id: row.user_id,
        session_fingerprint: row.session_fingerprint,
        device_label: row.device_label,
        ip_address: row.ip_address,
        user_agent: row.user_agent,
        last_active_at: row.last_active_at,
        expires_at: row.expires_at,
        is_revoked: Boolean(row.is_revoked),
        revoked_at: row.revoked_at,
        created_at: row.created_at,
        is_current: Boolean(
          currentFingerprint && row.session_fingerprint === currentFingerprint
        ),
      }));
    } catch {
      return [];
    }
  }

  async revokeSession(
    sessionId: string
  ): Promise<{ success: boolean; error?: string }> {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user || !this.isUserAuthorizedByDeploymentPolicy(user.id)) {
      return { success: false, error: "Sesión no autorizada." };
    }

    const nowIso = new Date().toISOString();
    const { error } = await supabase
      .from("auth_active_sessions")
      .update({
        is_revoked: true,
        revoked_at: nowIso,
      })
      .eq("id", sessionId)
      .eq("user_id", user.id);

    if (error) {
      return {
        success: false,
        error: error.message || "No se pudo revocar la sesión seleccionada.",
      };
    }

    await this.recordLoginLog({
      userId: user.id,
      identifier: user.email ?? user.id,
      loginMethod: "EMAIL_PASSWORD",
      status: "SESSION_REVOKED",
    });

    return { success: true };
  }

  async revokeAllOtherSessions(
    userId: string,
    currentFingerprint: string
  ): Promise<{ success: boolean; revokedCount: number; error?: string }> {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (
      !user ||
      user.id !== userId ||
      !this.isUserAuthorizedByDeploymentPolicy(user.id)
    ) {
      return { success: false, revokedCount: 0, error: "Sesión no autorizada." };
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await supabase
      .from("auth_active_sessions")
      .update({
        is_revoked: true,
        revoked_at: nowIso,
      })
      .eq("user_id", userId)
      .eq("is_revoked", false)
      .neq("session_fingerprint", currentFingerprint)
      .select("id");

    if (error) {
      return {
        success: false,
        revokedCount: 0,
        error: error.message || "No se pudieron cerrar las sesiones remotas.",
      };
    }

    await supabase.auth.signOut({ scope: "others" });

    await this.recordLoginLog({
      userId: user.id,
      identifier: user.email ?? user.id,
      loginMethod: "EMAIL_PASSWORD",
      status: "SESSION_REVOKED",
    });

    return { success: true, revokedCount: data?.length ?? 0 };
  }

  async getLoginLogs(
    userId: string,
    limit = 20
  ): Promise<AuthSecurityLog[]> {
    const supabase = await createServerSupabase();

    try {
      const { data, error } = await supabase
        .from("auth_login_logs")
        .select(
          "id, user_id, identifier, login_method, status, ip_address, user_agent, failure_reason, created_at"
        )
        .or(`user_id.eq.${userId},user_id.is.null`)
        .order("created_at", { ascending: false })
        .limit(limit);

      if (error || !data) {
        return [];
      }

      return data.map((row) => ({
        id: row.id,
        user_id: row.user_id,
        identifier: row.identifier,
        login_method: row.login_method,
        status: row.status,
        ip_address: row.ip_address,
        user_agent: row.user_agent,
        failure_reason: row.failure_reason,
        created_at: row.created_at,
      }));
    } catch {
      return [];
    }
  }

  async requestRecovery(
    input: RequestCascadeRecoveryInput,
    meta?: AuthRequestMeta
  ): Promise<{ data: AuthRecoveryRequest | null; error?: string }> {
    if (!AUTH_CONFIG.recoveryMethods.includes(input.recovery_channel)) {
      return {
        data: null,
        error: "El canal de recuperación solicitado no está habilitado.",
      };
    }

    const resolvedMeta = meta ?? (await extractServerRequestMeta());
    const supabase = await createServerSupabase();

    if (
      input.recovery_channel === "EMAIL_LINK" &&
      input.target_identifier.includes("@")
    ) {
      await supabase.auth.resetPasswordForEmail(
        input.target_identifier.trim().toLowerCase()
      );
    }

    const adminSupabase = createAdminSupabase();
    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();

    const { data, error } = await adminSupabase
      .from("auth_recovery_requests")
      .insert({
        target_user_id: null,
        target_identifier: input.target_identifier,
        recovery_channel: input.recovery_channel,
        status:
          input.recovery_channel === "EMAIL_LINK" ? "COMPLETED" : "PENDING",
        requested_ip: resolvedMeta.ipAddress,
        requested_user_agent: resolvedMeta.userAgent,
        expires_at: expiresAt,
        notes: input.notes ?? null,
      })
      .select(
        "id, target_user_id, target_identifier, recovery_channel, status, requested_ip, requested_user_agent, approved_by_user_id, approved_at, expires_at, notes, created_at"
      )
      .single();

    if (error || !data) {
      return {
        data: null,
        error:
          error?.message ?? "No se pudo registrar la solicitud de recuperación.",
      };
    }

    return { data };
  }

  async approveRecoveryRequest(
    requestId: string,
    approverUserId: string
  ): Promise<{ success: boolean; error?: string }> {
    const supabase = await createServerSupabase();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (
      !user ||
      user.id !== approverUserId ||
      !this.isUserAuthorizedByDeploymentPolicy(user.id)
    ) {
      return {
        success: false,
        error: "No tienes permisos para aprobar solicitudes de recuperación.",
      };
    }

    const { error } = await supabase
      .from("auth_recovery_requests")
      .update({
        status: "APPROVED",
        approved_by_user_id: approverUserId,
        approved_at: new Date().toISOString(),
      })
      .eq("id", requestId)
      .eq("status", "PENDING");

    if (error) {
      return {
        success: false,
        error: error.message || "No se pudo aprobar la solicitud.",
      };
    }

    return { success: true };
  }

  async sendPasswordRecoveryEmail(
    email: string,
    redirectTo: string,
    meta?: AuthRequestMeta
  ): Promise<{ success: boolean; error?: string }> {
    const resolvedMeta = meta ?? (await extractServerRequestMeta());
    const normalizedEmail = email.trim().toLowerCase();
    const supabase = await createServerSupabase();

    const { error } = await supabase.auth.resetPasswordForEmail(
      normalizedEmail,
      {
        redirectTo,
      }
    );

    await this.recordLoginLog({
      userId: null,
      identifier: normalizedEmail,
      loginMethod: "MAGIC_LINK",
      status: error ? "FAILED" : "SUCCESS",
      meta: resolvedMeta,
      failureReason: error
        ? error.message
        : "PASSWORD_RECOVERY_EMAIL_SENT",
    });

    if (error) {
      return {
        success: false,
        error:
          error.message ||
          "No se pudo enviar el enlace de recuperación por correo.",
      };
    }

    return { success: true };
  }

  async completePasswordReset(
    newPassword: string,
    meta?: AuthRequestMeta
  ): Promise<{ success: boolean; error?: string }> {
    const resolvedMeta = meta ?? (await extractServerRequestMeta());
    const supabase = await createServerSupabase();

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return {
        success: false,
        error:
          "El enlace de recuperación expiró o la sesión ya no es válida. Solicita uno nuevo.",
      };
    }

    if (!this.isUserAuthorizedByDeploymentPolicy(user.id)) {
      await this.recordLoginLog({
        userId: user.id,
        identifier: user.email ?? user.id,
        loginMethod: "MAGIC_LINK",
        status: "UNAUTHORIZED_UID",
        meta: resolvedMeta,
        failureReason: "Identidad fuera de política STRICT_SINGLE_ADMIN",
      });
      await supabase.auth.signOut();
      return {
        success: false,
        error:
          "Acceso denegado: este usuario no está autorizado para el Plano de Control.",
      };
    }

    const { error: updateError } = await supabase.auth.updateUser({
      password: newPassword,
    });

    if (updateError) {
      return {
        success: false,
        error:
          updateError.message || "No se pudo actualizar la nueva contraseña.",
      };
    }

    try {
      await supabase.from("auth_user_security_profiles").upsert(
        {
          user_id: user.id,
          email: user.email ?? null,
          must_change_password: false,
          failed_attempts_count: 0,
          locked_until: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
    } catch {
      // Continuar si el perfil aún no está migrado.
    }

    await this.recordLoginLog({
      userId: user.id,
      identifier: user.email ?? user.id,
      loginMethod: "MAGIC_LINK",
      status: "PASSWORD_CHANGED",
      meta: resolvedMeta,
    });

    return { success: true };
  }

  async registerPasskeyRecord(
    userId: string,
    data: {
      credentialId: string;
      publicKey?: string | null;
      counter?: number;
      friendlyName: string;
      deviceType?: string | null;
      transports?: string[];
    },
    meta?: AuthRequestMeta
  ): Promise<{ data: AuthWebAuthnCredential | null; error?: string }> {
    const resolvedMeta = meta ?? (await extractServerRequestMeta());
    const supabase = await createServerSupabase();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (
      !user ||
      user.id !== userId ||
      !this.isUserAuthorizedByDeploymentPolicy(user.id)
    ) {
      return { data: null, error: "Sesión no autorizada para registrar Passkey." };
    }

    const nowIso = new Date().toISOString();
    const { data: saved, error } = await supabase
      .from("auth_webauthn_credentials")
      .upsert(
        {
          user_id: userId,
          credential_id: data.credentialId,
          public_key: data.publicKey ?? null,
          counter: data.counter ?? 0,
          friendly_name: data.friendlyName,
          device_type: data.deviceType ?? null,
          transports: data.transports ?? [],
          last_used_at: nowIso,
        },
        { onConflict: "credential_id" }
      )
      .select(
        "id, user_id, credential_id, public_key, counter, friendly_name, device_type, transports, last_used_at, created_at"
      )
      .single();

    if (error || !saved) {
      return {
        data: null,
        error:
          error?.message ??
          "No se pudo guardar el registro del Passkey en la base de datos.",
      };
    }

    await this.recordLoginLog({
      userId: user.id,
      identifier: user.email ?? user.id,
      loginMethod: "PASSKEY_WEBAUTHN",
      status: "PASSKEY_REGISTERED",
      meta: resolvedMeta,
    });

    return {
      data: {
        id: saved.id,
        user_id: saved.user_id,
        credential_id: saved.credential_id,
        public_key: saved.public_key ?? null,
        counter: Number(saved.counter ?? 0),
        friendly_name: saved.friendly_name,
        device_type: saved.device_type ?? null,
        transports: Array.isArray(saved.transports)
          ? saved.transports.filter(
              (item): item is string => typeof item === "string"
            )
          : [],
        last_used_at: saved.last_used_at ?? null,
        created_at: saved.created_at,
      },
    };
  }

  async listPasskeyRecords(userId: string): Promise<AuthWebAuthnCredential[]> {
    const supabase = await createServerSupabase();

    try {
      const { data, error } = await supabase
        .from("auth_webauthn_credentials")
        .select(
          "id, user_id, credential_id, public_key, counter, friendly_name, device_type, transports, last_used_at, created_at"
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

      if (error || !data) {
        return [];
      }

      return data.map((row) => ({
        id: row.id,
        user_id: row.user_id,
        credential_id: row.credential_id,
        public_key: row.public_key ?? null,
        counter: Number(row.counter ?? 0),
        friendly_name: row.friendly_name,
        device_type: row.device_type ?? null,
        transports: Array.isArray(row.transports)
          ? row.transports.filter(
              (item): item is string => typeof item === "string"
            )
          : [],
        last_used_at: row.last_used_at ?? null,
        created_at: row.created_at,
      }));
    } catch {
      return [];
    }
  }

  async removePasskeyRecord(
    userId: string,
    recordId: string,
    meta?: AuthRequestMeta
  ): Promise<{
    success: boolean;
    deletedCredentialId?: string;
    error?: string;
  }> {
    const resolvedMeta = meta ?? (await extractServerRequestMeta());
    const supabase = await createServerSupabase();

    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (
      !user ||
      user.id !== userId ||
      !this.isUserAuthorizedByDeploymentPolicy(user.id)
    ) {
      return { success: false, error: "Sesión no autorizada." };
    }

    const { data: deleted, error } = await supabase
      .from("auth_webauthn_credentials")
      .delete()
      .eq("id", recordId)
      .eq("user_id", userId)
      .select("id, credential_id")
      .maybeSingle();

    if (error) {
      return {
        success: false,
        error: error.message || "No se pudo eliminar el registro del Passkey.",
      };
    }

    if (!deleted) {
      return {
        success: false,
        error: "No se encontró el Passkey solicitado.",
      };
    }

    await this.recordLoginLog({
      userId: user.id,
      identifier: user.email ?? user.id,
      loginMethod: "PASSKEY_WEBAUTHN",
      status: "PASSKEY_REMOVED",
      meta: resolvedMeta,
    });

    return {
      success: true,
      deletedCredentialId: deleted.credential_id,
    };
  }

  async logPasskeyLoginAttempt(
    userId: string | null,
    identifier: string,
    status: AuthLogStatus,
    meta?: AuthRequestMeta,
    failureReason?: string | null
  ): Promise<void> {
    await this.recordLoginLog({
      userId,
      identifier,
      loginMethod: "PASSKEY_WEBAUTHN",
      status,
      meta,
      failureReason,
    });
  }

  async getUserRolesAndPermissions(
    userId: string,
    tenantId?: string
  ): Promise<AuthUserPermissionSummary[]> {
    const supabase = await createServerSupabase();

    try {
      const { data: userRoles, error: userRolesError } = await supabase
        .from("auth_user_roles")
        .select("role_id, tenant_id")
        .eq("user_id", userId);

      if (userRolesError || !userRoles || userRoles.length === 0) {
        return [];
      }

      const filteredAssignments = userRoles.filter((assignment) => {
        if (!tenantId) {
          return true;
        }
        return (
          assignment.tenant_id === tenantId || assignment.tenant_id === null
        );
      });

      const roleIds = Array.from(
        new Set(
          filteredAssignments
            .map((assignment) => assignment.role_id)
            .filter((roleId): roleId is string => typeof roleId === "string")
        )
      );

      if (roleIds.length === 0) {
        return [];
      }

      const [rolesResponse, permissionsResponse] = await Promise.all([
        supabase
          .from("auth_roles")
          .select(
            "id, tenant_id, slug, name, description, is_system, created_at"
          )
          .in("id", roleIds),
        supabase
          .from("auth_role_permissions")
          .select("*")
          .in("role_id", roleIds),
      ]);

      if (rolesResponse.error || !rolesResponse.data) {
        return [];
      }

      const roleById = new Map<string, AuthRole>();
      for (const roleRow of rolesResponse.data) {
        roleById.set(roleRow.id, {
          id: roleRow.id,
          tenant_id: roleRow.tenant_id ?? null,
          slug: roleRow.slug,
          name: roleRow.name,
          description: roleRow.description ?? null,
          is_system: Boolean(roleRow.is_system),
          created_at: roleRow.created_at,
        });
      }

      const permissionsByRoleId = new Map<string, Set<string>>();
      if (!permissionsResponse.error && permissionsResponse.data) {
        for (const row of permissionsResponse.data as Record<
          string,
          unknown
        >[]) {
          const roleId = typeof row.role_id === "string" ? row.role_id : null;
          const permission = extractPermissionKey(row);
          if (!roleId || !permission) {
            continue;
          }
          const existing = permissionsByRoleId.get(roleId) ?? new Set<string>();
          existing.add(permission);
          permissionsByRoleId.set(roleId, existing);
        }
      }

      const summaries: AuthUserPermissionSummary[] = [];
      for (const assignment of filteredAssignments) {
        const role = roleById.get(assignment.role_id);
        if (!role) {
          continue;
        }
        const resolvedTenantId =
          typeof assignment.tenant_id === "string"
            ? assignment.tenant_id
            : role.tenant_id;

        summaries.push({
          roleSlug: role.slug,
          roleName: role.name,
          tenantId: resolvedTenantId,
          permissions: Array.from(permissionsByRoleId.get(role.id) ?? []),
        });
      }

      return summaries;
    } catch {
      return [];
    }
  }
}
