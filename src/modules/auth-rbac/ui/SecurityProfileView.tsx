"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Fingerprint,
  KeyRound,
  Laptop,
  Loader2,
  QrCode,
  ShieldCheck,
  Smartphone,
  Trash2,
  UserCheck,
} from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { ToastBanner } from "@/core/ui/molecules/ToastBanner";
import { enrollBrowserPasskey } from "../client/webauthn.client";
import {
  changePasswordAction,
  confirmMfaEnrollmentAction,
  deletePasskeyAction,
  disableMfaAction,
  enrollMfaAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  updateSecurityProfileAction,
} from "../actions";
import type {
  AuthLogStatus,
  AuthLoginMethod,
  AuthMfaChannel,
  MfaTotpEnrollment,
  SecurityDashboardData,
} from "../domain/types";

export interface SecurityProfileViewProps {
  initialData: SecurityDashboardData;
}

const MFA_CHANNEL_LABELS: Record<AuthMfaChannel, string> = {
  TOTP_APP: "Aplicación autenticadora (TOTP)",
  EMAIL_OTP: "Código temporal por correo",
  WHATSAPP_OTP: "Código temporal por WhatsApp",
  PASSKEY_2FA: "Llave biométrica Passkey",
  BACKUP_CODES: "Códigos de respaldo",
};

const LOGIN_METHOD_LABELS: Record<AuthLoginMethod, string> = {
  EMAIL_PASSWORD: "Correo y contraseña",
  USERNAME_PASSWORD: "Usuario y contraseña",
  PASSKEY_WEBAUTHN: "Passkey WebAuthn",
  PIN_PAD: "PIN numérico",
  GOOGLE_OAUTH: "Google OAuth",
  MAGIC_LINK: "Enlace mágico",
};

const LOG_STATUS_META: Record<
  AuthLogStatus,
  { label: string; colorClass: string }
> = {
  SUCCESS: { label: "Acceso concedido", colorClass: "text-[#0D5C54]" },
  MFA_VERIFIED: { label: "2FA verificado", colorClass: "text-[#0D5C54]" },
  MFA_REQUIRED: { label: "Desafío 2FA", colorClass: "text-[#166088]" },
  PASSWORD_CHANGED: { label: "Clave actualizada", colorClass: "text-[#166088]" },
  SESSION_REVOKED: { label: "Sesión cerrada", colorClass: "text-[#166088]" },
  FAILED: { label: "Credencial fallida", colorClass: "text-[#832158]" },
  MFA_FAILED: { label: "2FA fallido", colorClass: "text-[#832158]" },
  LOCKED: { label: "Cuenta bloqueada", colorClass: "text-[#832158]" },
  UNAUTHORIZED_UID: { label: "No autorizado", colorClass: "text-[#832158]" },
  PASSKEY_REGISTERED: { label: "Passkey vinculado", colorClass: "text-[#0D5C54]" },
  PASSKEY_REMOVED: { label: "Passkey revocado", colorClass: "text-[#832158]" },
};

function normalizeQrDataUri(qrCodeSvg: string): string {
  const trimmed = qrCodeSvg.trim();
  const utf8Prefix = "data:image/svg+xml;utf-8,";
  if (trimmed.startsWith(utf8Prefix)) {
    const rawPart = trimmed.slice(utf8Prefix.length);
    if (rawPart.startsWith("<svg")) {
      return `data:image/svg+xml;utf8,${encodeURIComponent(rawPart)}`;
    }
    return trimmed;
  }
  if (trimmed.startsWith("data:image/")) {
    return trimmed;
  }
  return `data:image/svg+xml;utf8,${encodeURIComponent(trimmed)}`;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-BO", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function SecurityProfileView({ initialData }: SecurityProfileViewProps) {
  const router = useRouter();

  // Toast
  const [toastMessage, setToastMessage] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  function triggerToast(message: string) {
    setToastMessage(message);
    setToastVisible(true);
  }

  // Cambio de contraseña
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // 2FA TOTP Enrollment & Unenroll
  const [unenrolledFactorIds, setUnenrolledFactorIds] = useState<string[]>([]);
  const [localAalOverride, setLocalAalOverride] = useState<
    "aal1" | "aal2" | null
  >(null);
  const mfaFactors = initialData.mfaFactors.filter(
    (factor) => !unenrolledFactorIds.includes(factor.id)
  );
  const currentAal = localAalOverride ?? initialData.currentAal;
  const verifiedTotp = mfaFactors.find(
    (factor) => factor.factorType === "totp" && factor.status === "verified"
  );
  const [pendingEnrollment, setPendingEnrollment] =
    useState<MfaTotpEnrollment | null>(null);
  const [totpVerificationCode, setTotpVerificationCode] = useState("");
  const [isMfaBusy, setIsMfaBusy] = useState(false);
  const [confirmingDisableMfa, setConfirmingDisableMfa] = useState(false);
  const [disableRequiresCode, setDisableRequiresCode] = useState(false);
  const [disableTotpCode, setDisableTotpCode] = useState("");
  const [disableMfaError, setDisableMfaError] = useState<string | null>(null);

  // Perfil secundario de respaldo
  const [username, setUsername] = useState(initialData.profile.username ?? "");
  const [secondaryEmail, setSecondaryEmail] = useState(
    initialData.profile.secondary_email ?? ""
  );
  const [primaryPhone, setPrimaryPhone] = useState(
    initialData.profile.primary_phone ?? ""
  );
  const [secondaryPhone, setSecondaryPhone] = useState(
    initialData.profile.secondary_phone ?? ""
  );
  const [preferredMfaChannel, setPreferredMfaChannel] =
    useState<AuthMfaChannel>(initialData.profile.preferred_mfa_channel);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Sesiones
  const [revokingSessionId, setRevokingSessionId] = useState<string | null>(
    null
  );
  const [isRevokingOthers, setIsRevokingOthers] = useState(false);

  // Passkeys / WebAuthn
  const [passkeyFriendlyName, setPasskeyFriendlyName] =
    useState("Laptop Principal");
  const [isEnrollingPasskey, setIsEnrollingPasskey] = useState(false);
  const [deletingPasskeyId, setDeletingPasskeyId] = useState<string | null>(
    null
  );

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsUpdatingPassword(true);

    try {
      const result = await changePasswordAction({
        currentPassword,
        newPassword,
        confirmPassword,
      });

      if (!result.success) {
        triggerToast(result.error);
        return;
      }

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      triggerToast("Contraseña actualizada correctamente.");
      router.refresh();
    } catch {
      triggerToast("Error de red al intentar cambiar la contraseña.");
    } finally {
      setIsUpdatingPassword(false);
    }
  }

  async function handleStartMfaEnrollment() {
    setIsMfaBusy(true);
    try {
      const result = await enrollMfaAction("Google Authenticator MoopCode");
      if (!result.success) {
        triggerToast(result.error);
        return;
      }

      setPendingEnrollment(result.enrollment);
      setTotpVerificationCode("");
      triggerToast("Escanea el código QR con Google Authenticator.");
    } catch {
      triggerToast("No se pudo generar el código QR 2FA.");
    } finally {
      setIsMfaBusy(false);
    }
  }

  async function handleConfirmMfaEnrollment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pendingEnrollment) return;

    setIsMfaBusy(true);
    try {
      const result = await confirmMfaEnrollmentAction({
        factorId: pendingEnrollment.factorId,
        code: totpVerificationCode.trim(),
      });

      if (!result.success) {
        triggerToast(result.error);
        return;
      }

      setPendingEnrollment(null);
      setTotpVerificationCode("");
      setLocalAalOverride("aal2");
      triggerToast("Autenticación en dos pasos activada.");
      router.refresh();
    } catch {
      triggerToast("Error al confirmar el código de verificación.");
    } finally {
      setIsMfaBusy(false);
    }
  }

  function resetDisableMfaCard() {
    setConfirmingDisableMfa(false);
    setDisableRequiresCode(false);
    setDisableTotpCode("");
    setDisableMfaError(null);
  }

  async function handleDisableMfa(factorId: string, codeOverride?: string) {
    if (disableRequiresCode && codeOverride === undefined) {
      return;
    }

    const cleanCode = codeOverride?.replace(/\D/g, "");
    if (cleanCode !== undefined && cleanCode.length !== 6) {
      setDisableMfaError("Ingresa los 6 dígitos de Google Authenticator.");
      return;
    }

    setIsMfaBusy(true);
    setDisableMfaError(null);
    try {
      const result = await disableMfaAction(factorId, cleanCode);
      if (!result.success) {
        if (result.requiresAal2) {
          setDisableRequiresCode(true);
          if (result.error) {
            setDisableMfaError(result.error);
          }
          return;
        }
        const message =
          result.error ?? "No se pudo desactivar el factor 2FA.";
        setDisableMfaError(message);
        triggerToast(message);
        return;
      }

      setPendingEnrollment(null);
      setUnenrolledFactorIds((prev) =>
        prev.includes(factorId) ? prev : [...prev, factorId]
      );
      setLocalAalOverride("aal1");
      resetDisableMfaCard();
      triggerToast("Factor de doble autenticación desactivado.");
      router.refresh();
    } catch {
      const fallback = "No se pudo desactivar el factor 2FA.";
      setDisableMfaError(fallback);
      triggerToast(fallback);
    } finally {
      setIsMfaBusy(false);
    }
  }

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSavingProfile(true);

    try {
      const result = await updateSecurityProfileAction({
        username,
        secondary_email: secondaryEmail,
        primary_phone: primaryPhone,
        secondary_phone: secondaryPhone,
        preferred_mfa_channel: preferredMfaChannel,
      });

      if (!result.success) {
        triggerToast(result.error);
        return;
      }

      triggerToast("Canales de respaldo guardados en tu perfil.");
      router.refresh();
    } catch {
      triggerToast("Error al guardar los canales secundarios.");
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function handleRevokeSession(sessionId: string) {
    setRevokingSessionId(sessionId);
    try {
      const result = await revokeSessionAction(sessionId);
      if (!result.success) {
        triggerToast(result.error);
        return;
      }

      triggerToast("Sesión remota cerrada.");
      router.refresh();
    } catch {
      triggerToast("No se pudo cerrar la sesión seleccionada.");
    } finally {
      setRevokingSessionId(null);
    }
  }

  async function handleRevokeOtherSessions() {
    setIsRevokingOthers(true);
    try {
      const result = await revokeOtherSessionsAction();
      if (!result.success) {
        triggerToast(result.error);
        return;
      }

      triggerToast("Se cerraron las demás sesiones remotas.");
      router.refresh();
    } catch {
      triggerToast("No se pudieron revocar las sesiones remotas.");
    } finally {
      setIsRevokingOthers(false);
    }
  }

  async function handleEnrollPasskey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const cleanName = passkeyFriendlyName.trim();
    if (cleanName.length < 2) {
      triggerToast("Ingresa un nombre descriptivo para identificar este equipo.");
      return;
    }

    setIsEnrollingPasskey(true);
    try {
      const browserResult = await enrollBrowserPasskey(cleanName);
      if (!browserResult.success) {
        triggerToast(browserResult.error);
        return;
      }

      setPasskeyFriendlyName("Laptop Principal");
      triggerToast("Passkey biométrico vinculado correctamente.");
      router.refresh();
    } catch {
      triggerToast("Error inesperado al vincular el Passkey.");
    } finally {
      setIsEnrollingPasskey(false);
    }
  }

  async function handleDeletePasskey(recordId: string) {
    setDeletingPasskeyId(recordId);
    try {
      const result = await deletePasskeyAction(recordId);
      if (!result.success) {
        triggerToast(result.error);
        return;
      }

      triggerToast("Passkey revocado de tu cuenta.");
      router.refresh();
    } catch {
      triggerToast("No se pudo revocar el Passkey seleccionado.");
    } finally {
      setDeletingPasskeyId(null);
    }
  }

  return (
    <div className="pb-16 md:pb-0">
      <ToastBanner
        visible={toastVisible}
        message={toastMessage}
        onClose={() => setToastVisible(false)}
      />

      {/* Cabecera Editorial */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 mb-8 border-b border-[#13191B]/15">
        <div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#4B555B] mb-2">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-[#166088] hover:text-[#13191B] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al Plano de Control
            </Link>
            <span className="text-[#13191B]/35 select-none" aria-hidden="true">
              ⟠
            </span>
            <span>Perfil de Seguridad y Accesos</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-semibold text-[#13191B]">
            Credenciales, 2FA &amp; Respaldo
          </h1>
          <p className="text-sm sm:text-base text-[#4B555B] mt-1 max-w-2xl">
            Administra tu contraseña maestra, Google Authenticator, canales
            secundarios de recuperación y sesiones verificadas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-5 sm:gap-7">
          <div>
            <span className="block text-xs text-[#788288]">Estado 2FA</span>
            <span
              className={`text-xl sm:text-2xl font-display font-semibold ${
                verifiedTotp ? "text-[#0D5C54]" : "text-[#13191B]"
              }`}
            >
              {verifiedTotp ? "Activo" : "Inactivo"}
            </span>
          </div>
          <div className="h-8 w-px bg-[#13191B]/15" />
          <div>
            <span className="block text-xs text-[#788288]">Nivel Sesión</span>
            <span className="text-xl sm:text-2xl font-display font-semibold tabular-nums text-[#0D5C54]">
              {currentAal}
            </span>
          </div>
        </div>
      </header>

      {/* Rejilla asimétrica de 12 columnas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* COLUMNA IZQUIERDA (7 cols): Identidad y Respaldo + Cambio de Contraseña + Sesiones Activas */}
        <div className="lg:col-span-7 flex flex-col gap-7">
          {/* Sección 1 — Identidad y Respaldo */}
          <ArchitectPanel rail="left" className="p-6 sm:p-7">
            <div className="flex items-start justify-between gap-3 mb-5">
              <div>
                <span className="block text-xs font-medium text-[#0D5C54] mb-1">
                  Sección 1 · Identidad y Respaldo
                </span>
                <h2 className="text-xl font-semibold text-[#13191B]">
                  Canales Secundarios y Alias
                </h2>
                <p className="text-xs sm:text-sm text-[#4B555B]">
                  Configura tu usuario corto para ingreso y los medios
                  alternativos de recuperación.
                </p>
              </div>
              <UserCheck className="h-4 w-4 text-[#0D5C54] shrink-0 mt-1" />
            </div>

            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="profileUsername"
                    className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                  >
                    Usuario corto (alias)
                  </label>
                  <input
                    id="profileUsername"
                    type="text"
                    disabled={isSavingProfile}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="ej. marcelo.admin"
                    className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="secondaryEmail"
                    className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                  >
                    Correo secundario de respaldo
                  </label>
                  <input
                    id="secondaryEmail"
                    type="email"
                    disabled={isSavingProfile}
                    value={secondaryEmail}
                    onChange={(e) => setSecondaryEmail(e.target.value)}
                    placeholder="respaldo@dominio.com"
                    className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="primaryPhone"
                    className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                  >
                    Teléfono principal
                  </label>
                  <input
                    id="primaryPhone"
                    type="tel"
                    disabled={isSavingProfile}
                    value={primaryPhone}
                    onChange={(e) => setPrimaryPhone(e.target.value)}
                    placeholder="+591 70000000"
                    className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm tabular-nums text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="secondaryPhone"
                    className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                  >
                    Teléfono secundario
                  </label>
                  <input
                    id="secondaryPhone"
                    type="tel"
                    disabled={isSavingProfile}
                    value={secondaryPhone}
                    onChange={(e) => setSecondaryPhone(e.target.value)}
                    placeholder="+591 79999999"
                    className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm tabular-nums text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="preferredMfaChannel"
                  className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                >
                  Canal preferido de verificación
                </label>
                <select
                  id="preferredMfaChannel"
                  disabled={isSavingProfile}
                  value={preferredMfaChannel}
                  onChange={(e) =>
                    setPreferredMfaChannel(e.target.value as AuthMfaChannel)
                  }
                  className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] transition-colors focus:border-[#832158] focus:outline-none"
                >
                  {(
                    Object.entries(MFA_CHANNEL_LABELS) as [
                      AuthMfaChannel,
                      string,
                    ][]
                  ).map(([channelKey, label]) => (
                    <option key={channelKey} value={channelKey}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium bg-[#13191B] text-[#F8F9FA] rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:bg-[#0D5C54] transition-colors disabled:opacity-60"
                >
                  {isSavingProfile ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Guardando...
                    </>
                  ) : (
                    "Guardar identidad y respaldo"
                  )}
                </button>
              </div>
            </form>
          </ArchitectPanel>

          {/* Sección 2 — Cambio de Contraseña */}
          <ArchitectPanel rail="top" className="p-6 sm:p-7">
            <div className="flex items-start justify-between gap-3 mb-5">
              <div>
                <span className="block text-xs font-medium text-[#166088] mb-1">
                  Sección 2 · Credencial Principal
                </span>
                <h2 className="text-xl font-semibold text-[#13191B]">
                  Cambio de Contraseña
                </h2>
                <p className="text-xs sm:text-sm text-[#4B555B]">
                  Verifica tu clave actual antes de establecer una nueva de al
                  menos 10 caracteres.
                </p>
              </div>
              <KeyRound className="h-4 w-4 text-[#166088] shrink-0 mt-1" />
            </div>

            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="currentPassword"
                  className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                >
                  Contraseña actual
                </label>
                <input
                  id="currentPassword"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="current-password"
                  disabled={isUpdatingPassword}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Ingresa tu contraseña vigente"
                  className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="newPassword"
                    className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                  >
                    Nueva contraseña
                  </label>
                  <input
                    id="newPassword"
                    type="password"
                    required
                    minLength={10}
                    autoComplete="new-password"
                    disabled={isUpdatingPassword}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Mínimo 10 caracteres"
                    className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="confirmPassword"
                    className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                  >
                    Confirmar nueva contraseña
                  </label>
                  <input
                    id="confirmPassword"
                    type="password"
                    required
                    minLength={10}
                    autoComplete="new-password"
                    disabled={isUpdatingPassword}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repite la nueva contraseña"
                    className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-1 flex justify-end">
                <button
                  type="submit"
                  disabled={isUpdatingPassword}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium bg-[#832158] text-white rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity disabled:opacity-60"
                >
                  {isUpdatingPassword ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Actualizando...
                    </>
                  ) : (
                    "Actualizar contraseña"
                  )}
                </button>
              </div>
            </form>
          </ArchitectPanel>

          {/* Sección 4A — Sesiones Activas */}
          <ArchitectPanel rail="left" className="p-6 sm:p-7">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
              <div>
                <span className="block text-xs font-medium text-[#166088] mb-1">
                  Sección 4 · Dispositivos Conectados
                </span>
                <h2 className="text-xl font-semibold text-[#13191B]">
                  Sesiones Activas
                </h2>
                <p className="text-xs sm:text-sm text-[#4B555B]">
                  Dispositivos con acceso vigente al Plano de Control.
                </p>
              </div>

              {initialData.activeSessions.length > 1 && (
                <button
                  type="button"
                  disabled={isRevokingOthers}
                  onClick={handleRevokeOtherSessions}
                  className="self-start sm:self-auto px-3.5 py-2 text-xs font-medium bg-[#832158] text-white rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity disabled:opacity-60"
                >
                  {isRevokingOthers
                    ? "Cerrando sesiones..."
                    : "Cerrar demás sesiones"}
                </button>
              )}
            </div>

            {initialData.activeSessions.length === 0 ? (
              <p className="text-xs text-[#788288]">
                Aún no hay sesiones registradas en la base de datos.
              </p>
            ) : (
              <div className="divide-y divide-[#13191B]/10">
                {initialData.activeSessions.map((session) => (
                  <div
                    key={session.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <Laptop className="h-4 w-4 text-[#166088]" />
                        <span className="text-sm font-semibold text-[#13191B]">
                          {session.device_label}
                        </span>
                        {session.is_current && (
                          <span className="text-xs font-medium text-[#0D5C54]">
                            · Sesión actual
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#4B555B] tabular-nums">
                        IP {session.ip_address ?? "Local"} · Actividad:{" "}
                        {formatDateTime(session.last_active_at)}
                      </p>
                    </div>

                    {!session.is_current && (
                      <button
                        type="button"
                        disabled={revokingSessionId === session.id}
                        onClick={() => handleRevokeSession(session.id)}
                        className="self-start sm:self-auto px-3 py-1.5 text-xs font-medium bg-[#832158] text-white rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity disabled:opacity-50"
                      >
                        {revokingSessionId === session.id
                          ? "Cerrando..."
                          : "Cerrar sesión"}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ArchitectPanel>
        </div>

        {/* COLUMNA DERECHA (5 cols): Sección 3 Google Authenticator 2FA QR + Sección 4B Bitácora */}
        <div className="lg:col-span-5 flex flex-col gap-7">
          {/* Sección 3 — Autenticación en Dos Pasos (Google Authenticator) */}
          <ArchitectPanel rail="top" className="p-6 sm:p-7">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <span className="block text-xs font-medium text-[#832158] mb-1">
                  Sección 3 · Doble Factor TOTP
                </span>
                <h2 className="text-xl font-semibold text-[#13191B]">
                  Google Authenticator (2FA)
                </h2>
                <p className="text-xs sm:text-sm text-[#4B555B]">
                  Protege tu sesión escaneando un código QR TOTP desde tu
                  teléfono móvil.
                </p>
              </div>
              <Smartphone className="h-4 w-4 text-[#832158] shrink-0 mt-1" />
            </div>

            {verifiedTotp ? (
              <div className="space-y-4">
                <div className="rounded-xl border border-[#0D5C54]/25 bg-[#0D5C54]/10 p-4">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#0D5C54]">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Google Authenticator verificado y activo</span>
                  </div>
                  <p className="mt-1 text-xs text-[#4B555B] tabular-nums">
                    Factor: {verifiedTotp.friendlyName ?? "Principal"} ·
                    Vinculado: {formatDateTime(verifiedTotp.createdAt)}
                  </p>
                </div>

                {confirmingDisableMfa ? (
                  <div className="rounded-xl border border-[#832158]/30 bg-[#832158]/8 p-4 space-y-3">
                    {disableRequiresCode ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleDisableMfa(
                            verifiedTotp.id,
                            disableTotpCode
                          );
                        }}
                        className="space-y-3"
                      >
                        <p className="text-xs font-medium text-[#13191B] leading-relaxed">
                          Por seguridad, tu sesión está en{" "}
                          <span className="font-semibold text-[#832158]">
                            {currentAal}
                          </span>
                          . Ingresa el código de 6 dígitos de Google
                          Authenticator para verificar tu identidad y desactivar
                          el 2FA.
                        </p>

                        <div>
                          <label
                            htmlFor="disableTotpCode"
                            className="mb-1.5 block text-[11px] font-semibold text-[#4B555B]"
                          >
                            Código de Google Authenticator
                          </label>
                          <input
                            id="disableTotpCode"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            autoComplete="one-time-code"
                            autoFocus
                            maxLength={6}
                            disabled={isMfaBusy}
                            value={disableTotpCode}
                            onChange={(e) => {
                              setDisableTotpCode(
                                e.target.value.replace(/\D/g, "").slice(0, 6)
                              );
                              if (disableMfaError) setDisableMfaError(null);
                            }}
                            placeholder="000000"
                            className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-center text-base font-display font-semibold tracking-[0.3em] text-[#13191B] tabular-nums placeholder-[#788288] focus:border-[#832158] focus:outline-none"
                          />
                        </div>

                        {disableMfaError && (
                          <p
                            role="alert"
                            className="text-xs font-medium text-[#832158]"
                          >
                            {disableMfaError}
                          </p>
                        )}

                        <div className="flex flex-wrap gap-2.5">
                          <button
                            type="submit"
                            disabled={isMfaBusy || disableTotpCode.length !== 6}
                            className="flex-1 py-2.5 px-3 text-xs font-medium bg-[#832158] text-white rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity disabled:opacity-55 cursor-pointer"
                          >
                            {isMfaBusy
                              ? "Verificando..."
                              : "Verificar y desactivar 2FA"}
                          </button>
                          <button
                            type="button"
                            disabled={isMfaBusy}
                            onClick={resetDisableMfaCard}
                            className="py-2.5 px-3 text-xs font-medium border border-[#13191B]/20 bg-[#F8F9FA] text-[#4B555B] rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:text-[#13191B] cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <p className="text-xs font-medium text-[#832158]">
                          ¿Confirmas desactivar la autenticación en dos pasos?
                          Tu cuenta quedará protegida únicamente por
                          contraseña.
                        </p>
                        {disableMfaError && (
                          <p
                            role="alert"
                            className="text-xs font-medium text-[#832158]"
                          >
                            {disableMfaError}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-2.5">
                          <button
                            type="button"
                            disabled={isMfaBusy}
                            onClick={() =>
                              void handleDisableMfa(verifiedTotp.id)
                            }
                            className="flex-1 py-2 px-3 text-xs font-medium bg-[#832158] text-white rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity disabled:opacity-60 cursor-pointer"
                          >
                            {isMfaBusy
                              ? "Verificando..."
                              : "Sí, desactivar 2FA"}
                          </button>
                          <button
                            type="button"
                            disabled={isMfaBusy}
                            onClick={resetDisableMfaCard}
                            className="py-2 px-3 text-xs font-medium border border-[#13191B]/20 bg-[#F8F9FA] text-[#4B555B] rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:text-[#13191B] cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={isMfaBusy}
                    onClick={() => {
                      setDisableMfaError(null);
                      setDisableRequiresCode(false);
                      setDisableTotpCode("");
                      setConfirmingDisableMfa(true);
                    }}
                    className="w-full py-2.5 px-4 text-xs sm:text-sm font-medium border border-[#832158]/40 text-[#832158] rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:bg-[#832158] hover:text-white transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    Desactivar 2FA
                  </button>
                )}
              </div>
            ) : pendingEnrollment ? (
              <form
                onSubmit={handleConfirmMfaEnrollment}
                className="space-y-4"
              >
                <div className="flex flex-col items-center rounded-xl border border-[#13191B]/12 bg-[#F8F9FA] p-4">
                  <Image
                    src={normalizeQrDataUri(pendingEnrollment.qrCodeSvg)}
                    alt="Código QR para Google Authenticator"
                    width={184}
                    height={184}
                    unoptimized
                    className="rounded-lg bg-white p-2 border border-[#13191B]/10"
                  />
                  <p className="mt-3 text-center text-xs text-[#4B555B]">
                    Escanea este código en Google Authenticator o ingresa la
                    llave manual:
                  </p>
                  <p className="mt-1 select-all rounded-md bg-[#E6E8E9] px-3 py-1.5 text-xs font-semibold tracking-wider text-[#13191B] tabular-nums break-all text-center">
                    {pendingEnrollment.secret}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="confirmTotpCode"
                    className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                  >
                    Código generado de 6 dígitos
                  </label>
                  <input
                    id="confirmTotpCode"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    autoFocus
                    disabled={isMfaBusy}
                    value={totpVerificationCode}
                    onChange={(e) =>
                      setTotpVerificationCode(
                        e.target.value.replace(/\D/g, "").slice(0, 6)
                      )
                    }
                    placeholder="000000"
                    className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-4 py-2.5 text-center font-display text-lg font-semibold tracking-[0.4em] text-[#13191B] tabular-nums focus:border-[#832158] focus:outline-none"
                  />
                </div>

                <div className="flex flex-col gap-2.5">
                  <button
                    type="submit"
                    disabled={isMfaBusy || totpVerificationCode.length !== 6}
                    className="w-full py-2.5 px-4 bg-[#832158] text-white text-xs sm:text-sm font-medium rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity disabled:opacity-60"
                  >
                    {isMfaBusy ? "Verificando..." : "Confirmar y activar 2FA"}
                  </button>

                  <button
                    type="button"
                    disabled={isMfaBusy}
                    onClick={() => setPendingEnrollment(null)}
                    className="w-full py-2 px-4 text-xs font-medium text-[#4B555B] border border-[#13191B]/20 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm bg-[#F8F9FA] hover:text-[#13191B]"
                  >
                    Cancelar enrolamiento
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-[#13191B]/12 bg-[#E6E8E9]/70 p-4 text-xs text-[#4B555B]">
                  La verificación en dos pasos está pendiente de activar.
                  Configura Google Authenticator para exigir un código de 6
                  dígitos tras iniciar sesión.
                </div>

                <button
                  type="button"
                  disabled={isMfaBusy}
                  onClick={handleStartMfaEnrollment}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#832158] text-white text-xs sm:text-sm font-medium rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity disabled:opacity-60"
                >
                  {isMfaBusy ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generando código QR...
                    </>
                  ) : (
                    <>
                      <QrCode className="h-4 w-4" />
                      Configurar Google Authenticator
                    </>
                  )}
                </button>
              </div>
            )}
          </ArchitectPanel>

          {/* Sección 3B — Passkeys y Dispositivos Biométricos */}
          <ArchitectPanel rail="left" className="p-6 sm:p-7">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <span className="block text-xs font-medium text-[#166088] mb-1">
                  Sección 3 · Acceso Biométrico WebAuthn
                </span>
                <h2 className="text-xl font-semibold text-[#13191B]">
                  Passkeys y Dispositivos Biométricos
                </h2>
                <p className="text-xs sm:text-sm text-[#4B555B]">
                  Vincula Windows Hello, Touch ID o Face ID para iniciar sesión
                  en un clic sin escribir contraseña.
                </p>
              </div>
              <Fingerprint className="h-4 w-4 text-[#166088] shrink-0 mt-1" />
            </div>

            <form onSubmit={handleEnrollPasskey} className="space-y-3 mb-5">
              <div>
                <label
                  htmlFor="passkeyFriendlyName"
                  className="mb-1.5 block text-xs font-medium text-[#4B555B]"
                >
                  Nombre del equipo
                </label>
                <input
                  id="passkeyFriendlyName"
                  type="text"
                  required
                  minLength={2}
                  maxLength={120}
                  disabled={isEnrollingPasskey}
                  value={passkeyFriendlyName}
                  onChange={(e) => setPasskeyFriendlyName(e.target.value)}
                  placeholder="ej. Laptop Principal"
                  className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none disabled:opacity-60"
                />
              </div>

              <button
                type="submit"
                disabled={isEnrollingPasskey}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#166088] text-white text-xs sm:text-sm font-medium rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                {isEnrollingPasskey ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Esperando confirmación biométrica...
                  </>
                ) : (
                  <>
                    <Fingerprint className="h-4 w-4" />
                    Vincular Passkey en esta laptop
                  </>
                )}
              </button>
            </form>

            {initialData.passkeys.length === 0 ? (
              <p className="text-xs text-[#788288]">
                Aún no hay Passkeys vinculados en este perfil.
              </p>
            ) : (
              <div className="divide-y divide-[#13191B]/10 border-t border-[#13191B]/10 pt-3">
                {initialData.passkeys.map((passkey) => (
                  <div
                    key={passkey.id}
                    className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#13191B] truncate">
                        {passkey.friendly_name}
                      </p>
                      <p className="mt-0.5 text-xs text-[#4B555B] tabular-nums">
                        {passkey.device_type ?? "Dispositivo WebAuthn"} ·{" "}
                        {formatDateTime(passkey.created_at)}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={deletingPasskeyId === passkey.id}
                      onClick={() => handleDeletePasskey(passkey.id)}
                      title="Revocar Passkey"
                      aria-label={`Revocar ${passkey.friendly_name}`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-[#13191B]/20 text-[#4B555B] rounded-lg hover:border-[#832158] hover:text-[#832158] transition-colors disabled:opacity-50 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>
                        {deletingPasskeyId === passkey.id
                          ? "Revocando..."
                          : "Revocar"}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </ArchitectPanel>

          {/* Sección 4B — Bitácora Cronológica de Accesos */}
          <ArchitectPanel rail="left" className="p-6 sm:p-7">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <span className="block text-xs font-medium text-[#0D5C54] mb-1">
                  Sección 4 · Auditoría Cronológica
                </span>
                <h2 className="text-xl font-semibold text-[#13191B]">
                  Bitácora de Inicios de Sesión
                </h2>
                <p className="text-xs sm:text-sm text-[#4B555B]">
                  Últimos 20 eventos de autenticación y seguridad.
                </p>
              </div>
              <ShieldCheck className="h-4 w-4 text-[#0D5C54] shrink-0 mt-1" />
            </div>

            {initialData.loginLogs.length === 0 ? (
              <p className="text-xs text-[#788288]">
                Sin eventos registrados todavía. Cada inicio o intento quedará
                auditado aquí.
              </p>
            ) : (
              <div className="space-y-2.5 text-xs text-[#4B555B]">
                {initialData.loginLogs.map((log) => {
                  const statusMeta = LOG_STATUS_META[log.status] ?? {
                    label: log.status,
                    colorClass: "text-[#4B555B]",
                  };
                  return (
                    <div
                      key={log.id}
                      className="flex items-start justify-between gap-3 py-2 border-b border-[#13191B]/10 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="tabular-nums text-[#788288]">
                            {formatDateTime(log.created_at)}
                          </span>
                          <span className="text-[#13191B]/30">·</span>
                          <span className="font-medium text-[#13191B]">
                            {LOGIN_METHOD_LABELS[log.login_method] ??
                              log.login_method}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[#788288] tabular-nums">
                          {log.identifier}
                          {log.ip_address ? ` · IP ${log.ip_address}` : ""}
                        </p>
                      </div>

                      <span
                        className={`font-medium whitespace-nowrap ${statusMeta.colorClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </ArchitectPanel>
        </div>
      </div>
    </div>
  );
}
