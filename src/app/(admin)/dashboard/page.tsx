import { Suspense } from "react";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Activity,
  ArrowUpRight,
  Fingerprint,
  FlaskConical,
  Inbox,
  KeyRound,
  Laptop,
  Lock,
  LogOut,
  ServerCog,
  Settings2,
  ShieldCheck,
  Users,
  Wallet,
} from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { isVaultKeyConfigured } from "@/core/security/vault-crypto";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import {
  getSecurityDashboardDataAction,
  logoutAction,
} from "@/modules/auth-rbac/actions";
import type {
  AuthLogStatus,
  AuthLoginMethod,
} from "@/modules/auth-rbac/domain/types";
import { CopyUidButton } from "../_components/CopyUidButton";

interface ActiveModuleSummary {
  slug: string;
  name: string;
  current_version: string;
  is_active: boolean;
}

const LOGIN_METHOD_LABELS: Record<AuthLoginMethod, string> = {
  EMAIL_PASSWORD: "Correo y clave",
  USERNAME_PASSWORD: "Alias y clave",
  PASSKEY_WEBAUTHN: "Passkey biométrico",
  PIN_PAD: "PIN rápido",
  GOOGLE_OAUTH: "Google OAuth",
  MAGIC_LINK: "Enlace temporal",
};

const LOG_STATUS_CONFIG: Record<
  AuthLogStatus,
  { label: string; colorClass: string }
> = {
  SUCCESS: { label: "Acceso exitoso", colorClass: "text-[#0D5C54]" },
  MFA_VERIFIED: { label: "2FA verificado", colorClass: "text-[#0D5C54]" },
  PASSKEY_REGISTERED: {
    label: "Passkey vinculado",
    colorClass: "text-[#0D5C54]",
  },
  PASSWORD_CHANGED: {
    label: "Clave actualizada",
    colorClass: "text-[#0D5C54]",
  },
  MFA_REQUIRED: {
    label: "Reto 2FA solicitado",
    colorClass: "text-[#166088]",
  },
  FAILED: { label: "Intento fallido", colorClass: "text-[#832158]" },
  LOCKED: { label: "Cuenta bloqueada", colorClass: "text-[#832158]" },
  MFA_FAILED: { label: "Código 2FA inválido", colorClass: "text-[#832158]" },
  UNAUTHORIZED_UID: { label: "UID no autorizado", colorClass: "text-[#832158]" },
  SESSION_REVOKED: { label: "Sesión revocada", colorClass: "text-[#832158]" },
  PASSKEY_REMOVED: { label: "Passkey revocado", colorClass: "text-[#832158]" },
};

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-BO", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "America/La_Paz",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

async function AdminOverviewContent() {
  await io();

  const dashboardRes = await getSecurityDashboardDataAction();
  if (!dashboardRes.success) {
    redirect("/login");
  }

  const dashboard = dashboardRes.data;
  const supabase = await createServerSupabase();

  const [
    pendingRecoveryRes,
    activeModulesRes,
    isFactoryAdminRes,
    unreadQuotesRes,
  ] = await Promise.all([
    supabase
      .from("auth_recovery_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "PENDING"),
    supabase
      .from("modules_catalog")
      .select("slug, name, current_version, is_active")
      .eq("is_active", true)
      .order("created_at", { ascending: true }),
    supabase.rpc("is_factory_admin"),
    supabase
      .from("public_quotes")
      .select("id", { count: "exact", head: true })
      .eq("status", "NUEVA"),
  ]);

  const pendingRecoveryCount = pendingRecoveryRes.count ?? 0;
  const unreadQuotesCount = unreadQuotesRes.error
    ? 0
    : Number(unreadQuotesRes.count ?? 0);
  const activeModules = (activeModulesRes.data ?? []) as ActiveModuleSummary[];
  const isFactoryAdminVerified =
    !isFactoryAdminRes.error && isFactoryAdminRes.data === true;
  const vaultConfigured = isVaultKeyConfigured();

  const isMfaActive = dashboard.mfaFactors.some(
    (factor) => factor.factorType === "totp" && factor.status === "verified"
  );

  const recentSessions = dashboard.activeSessions.slice(0, 4);
  const recentLogs = dashboard.loginLogs.slice(0, 5);
  const modulesSummaryText =
    activeModules
      .map((mod) => `${mod.slug} v${mod.current_version}`)
      .join(" · ") || "Sin registros en modules_catalog";

  return (
    <div className="pb-14 md:pb-0">
      {/* Cabecera Editorial Compacta en Una Sola Línea */}
      <header className="flex flex-col xl:flex-row xl:items-end justify-between gap-5 pb-6 mb-7 border-b border-[#13191B]/15">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-[#4B555B] mb-2">
            <span>Cifrado AES-256-GCM</span>
            <span className="text-[#13191B]/35 select-none" aria-hidden="true">
              ⟠
            </span>
            <span>Administrador Único</span>
            <span className="text-[#13191B]/35 select-none" aria-hidden="true">
              ⟠
            </span>
            <Link
              href="/security"
              className="inline-flex items-center gap-2 text-[#166088] hover:text-[#832158] transition-colors"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span>Perfil y Seguridad</span>
              <span
                className={isMfaActive ? "text-[#0D5C54]" : "text-[#832158]"}
              >
                · 2FA {isMfaActive ? "Activo" : "Pendiente"}
              </span>
            </Link>
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold text-[#13191B]">
            MoopCode Control Plane
          </h1>
          <p className="text-sm sm:text-base text-[#4B555B] mt-1 max-w-2xl">
            Gobierno modular, despliegue continuo y control de acceso real sobre
            infraestructura PyMe.
          </p>
        </div>

        {/* 4 indicadores clave en una sola fila horizontal */}
        <div className="flex items-center gap-5 sm:gap-6 flex-nowrap overflow-x-auto shrink-0 custom-scroll pb-1 xl:pb-0">
          <div className="shrink-0">
            <span className="block text-xs text-[#788288] whitespace-nowrap">
              Estado 2FA
            </span>
            <span
              className={`text-xl sm:text-2xl font-display font-semibold whitespace-nowrap ${
                isMfaActive ? "text-[#0D5C54]" : "text-[#832158]"
              }`}
            >
              {isMfaActive ? "Activo" : "Pendiente"}
            </span>
          </div>
          <div className="h-8 w-px bg-[#13191B]/15 shrink-0" />
          <div className="shrink-0">
            <span className="block text-xs text-[#788288] whitespace-nowrap">
              Garantía MFA
            </span>
            <span className="text-xl sm:text-2xl font-display font-semibold tabular-nums whitespace-nowrap text-[#13191B]">
              {dashboard.currentAal} · {dashboard.nextAal}
            </span>
          </div>
          <div className="h-8 w-px bg-[#13191B]/15 shrink-0" />
          <div className="shrink-0">
            <span className="block text-xs text-[#788288] whitespace-nowrap">
              Pilares Activos
            </span>
            <span className="text-xl sm:text-2xl font-display font-semibold tabular-nums whitespace-nowrap text-[#13191B]">
              05 de 05
            </span>
          </div>
          <div className="h-8 w-px bg-[#13191B]/15 shrink-0" />
          <div className="shrink-0">
            <span className="block text-xs text-[#788288] whitespace-nowrap">
              Bóveda
            </span>
            <span
              className={`text-xl sm:text-2xl font-display font-semibold tabular-nums whitespace-nowrap ${
                vaultConfigured ? "text-[#13191B]" : "text-[#832158]"
              }`}
            >
              {vaultConfigured ? "100% Cifrada" : "Sin Llave"}
            </span>
          </div>
        </div>
      </header>

      {unreadQuotesCount > 0 && (
        <ArchitectPanel
          rail="left"
          className="mb-6 px-5 py-4 border-[#832158]/28 bg-[#F2F4F5]/95 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-xl bg-[#832158]/10 border border-[#832158]/20 flex items-center justify-center text-[#832158]">
              <Inbox className="h-[18px] w-[18px]" strokeWidth={1.75} />
            </div>
            <p className="font-display text-sm sm:text-base font-semibold text-[#13191B] tabular-nums">
              {unreadQuotesCount}{" "}
              {unreadQuotesCount === 1
                ? "nueva cotización recibida desde la web"
                : "nuevas cotizaciones recibidas desde la web"}
            </p>
          </div>

          <Link
            href="/clients?tab=quotes"
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-5 py-2 text-xs sm:text-sm font-semibold bg-[#832158] text-white btn-asymmetric hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
          >
            <span>Revisar</span>
            <ArrowUpRight className="h-4 w-4" strokeWidth={1.8} />
          </Link>
        </ArchitectPanel>
      )}

      {/* FILA SUPERIOR (12 columnas) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch mb-6">
        {/* Columna Izquierda (7 cols): Seguridad Activa & Control de Acceso */}
        <ArchitectPanel rail="left" className="lg:col-span-7 p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 mb-5 border-b border-[#13191B]/12">
            <div>
              <h2 className="text-xl font-semibold text-[#13191B]">
                Seguridad Activa &amp; Control de Acceso
              </h2>
              <p className="text-xs sm:text-sm text-[#4B555B]">
                Sesión autenticada en servidor, biometría vinculada y estado del
                perímetro RBAC.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                href="/security"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#13191B]/22 bg-[#F8F9FA] text-[#13191B] rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:border-[#166088] hover:text-[#166088] transition-colors whitespace-nowrap"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Gestionar 2FA y Clave
              </Link>
              <form action={logoutAction}>
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[#832158] text-white rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:opacity-95 transition-opacity whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Cerrar sesión
                </button>
              </form>
            </div>
          </div>

          {/* 4 bloques internos en grid 2 columnas */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Bloque 1: Identidad del Operador */}
            <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#13191B]">
                  <KeyRound className="h-4 w-4 text-[#166088]" />
                  <span>Identidad del Operador</span>
                </div>
                <span className="text-xs font-medium text-[#0D5C54]">
                  Operativo
                </span>
              </div>
              <p className="text-xs font-medium text-[#13191B] break-all">
                {dashboard.email ?? "Sin correo principal"}
              </p>
              <p className="text-xs text-[#4B555B]">
                Alias corto:{" "}
                <span className="font-medium text-[#13191B]">
                  {dashboard.profile.username ?? "Sin alias configurado"}
                </span>
              </p>
              <div className="pt-1 flex items-center justify-between gap-2 border-t border-[#13191B]/10">
                <span className="text-[11px] text-[#788288] tabular-nums truncate">
                  UID {dashboard.userId}
                </span>
                <CopyUidButton uid={dashboard.userId} />
              </div>
            </div>

            {/* Bloque 2: Política de Perímetro */}
            <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#13191B]">
                  <ShieldCheck className="h-4 w-4 text-[#0D5C54]" />
                  <span>Política de Perímetro</span>
                </div>
                <span className="text-xs font-semibold text-[#0D5C54] tabular-nums">
                  Nivel {dashboard.currentAal}
                </span>
              </div>
              <div className="space-y-1.5 text-xs text-[#4B555B]">
                <div className="flex items-center justify-between gap-2">
                  <span>Edición activa</span>
                  <span className="font-semibold text-[#13191B]">
                    {AUTH_CONFIG.tier}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Modo de despliegue</span>
                  <span className="font-medium text-[#13191B]">
                    {AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN"
                      ? "Administrador único"
                      : "Multi-inquilino RBAC"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Política 2FA</span>
                  <span className="font-medium text-[#166088]">
                    {AUTH_CONFIG.mfaPolicy === "OPTIONAL"
                      ? "Opcional configurable"
                      : AUTH_CONFIG.mfaPolicy}
                  </span>
                </div>
              </div>
            </div>

            {/* Bloque 3: Métodos Activos */}
            <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#13191B]">
                <Fingerprint className="h-4 w-4 text-[#832158]" />
                <span>Métodos Activos</span>
              </div>
              <div className="space-y-1.5 text-xs text-[#4B555B]">
                <div className="flex items-center justify-between gap-2">
                  <span>Contraseña y alias</span>
                  <span className="font-medium text-[#0D5C54]">Habilitado</span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Passkeys vinculados</span>
                  <span className="font-semibold text-[#13191B] tabular-nums">
                    {dashboard.passkeys.length}{" "}
                    {dashboard.passkeys.length === 1
                      ? "dispositivo"
                      : "dispositivos"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Google Authenticator</span>
                  <span
                    className={`font-medium ${
                      isMfaActive ? "text-[#0D5C54]" : "text-[#832158]"
                    }`}
                  >
                    {isMfaActive ? "Activo" : "Pendiente"}
                  </span>
                </div>
              </div>
            </div>

            {/* Bloque 4: Estado del Servidor Auth */}
            <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#13191B]">
                <ServerCog className="h-4 w-4 text-[#166088]" />
                <span>Estado del Servidor Auth</span>
              </div>
              <div className="space-y-1.5 text-xs text-[#4B555B]">
                <div className="flex items-center justify-between gap-2">
                  <span>Políticas RLS</span>
                  <span
                    className={`font-semibold ${
                      isFactoryAdminVerified
                        ? "text-[#0D5C54]"
                        : "text-[#832158]"
                    }`}
                  >
                    {isFactoryAdminVerified
                      ? "Verificada (is_factory_admin)"
                      : "Sin permiso RLS"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Recuperaciones pendientes</span>
                  <span
                    className={`font-semibold tabular-nums ${
                      pendingRecoveryCount > 0
                        ? "text-[#832158]"
                        : "text-[#0D5C54]"
                    }`}
                  >
                    {pendingRecoveryCount}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Correo de respaldo</span>
                  <span className="font-medium text-[#13191B] truncate max-w-[160px]">
                    {dashboard.profile.secondary_email ?? "No configurado"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </ArchitectPanel>

        {/* Columna Derecha (5 cols): Bóveda Simétrica & Resguardo */}
        <ArchitectPanel
          rail="top"
          className="lg:col-span-5 p-6 flex flex-col justify-between gap-5"
        >
          <div>
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h2 className="text-xl font-semibold text-[#13191B]">
                  Bóveda Simétrica &amp; Resguardo
                </h2>
                <p className="text-xs sm:text-sm text-[#4B555B]">
                  Cifrado en servidor para secretos, integraciones y módulos
                  registrados del Control Plane.
                </p>
              </div>
              <Lock className="h-4 w-4 shrink-0 text-[#832158] mt-1" />
            </div>

            <div className="bg-[#E6E8E9]/70 border border-[#13191B]/12 rounded-xl p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B555B]">Algoritmo activo</span>
                <span className="font-semibold text-[#13191B] tabular-nums">
                  AES-256-GCM
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B555B]">Vector e integridad</span>
                <span className="font-medium text-[#0D5C54] tabular-nums">
                  IV 96-bit · Auth Tag 128-bit
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#4B555B]">Llave maestra de bóveda</span>
                <span
                  className={`font-semibold ${
                    vaultConfigured ? "text-[#0D5C54]" : "text-[#832158]"
                  }`}
                >
                  {vaultConfigured ? "Configurada en servidor" : "Faltante"}
                </span>
              </div>
              <div className="pt-2 border-t border-[#13191B]/10 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#4B555B]">Módulos en catálogo</span>
                  <span className="font-semibold text-[#166088] tabular-nums">
                    {activeModules.length}{" "}
                    {activeModules.length === 1 ? "activo" : "activos"}
                  </span>
                </div>
                <p className="text-[11px] text-[#4B555B] tabular-nums truncate">
                  {modulesSummaryText}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#13191B]/10">
            <Link
              href="/lab"
              className="flex items-center justify-between gap-2 px-4 py-2.5 bg-[#13191B] text-[#F8F9FA] text-xs font-medium rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:bg-[#0D5C54] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <FlaskConical className="h-3.5 w-3.5" />
                Laboratorio
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/clients"
              className="flex items-center justify-between gap-2 px-4 py-2.5 bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/22 text-xs font-medium rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:border-[#166088] hover:text-[#166088] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Users className="h-3.5 w-3.5" />
                Clientes y R2
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/finance"
              className="flex items-center justify-between gap-2 px-4 py-2.5 bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/22 text-xs font-medium rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:border-[#0D5C54] hover:text-[#0D5C54] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Wallet className="h-3.5 w-3.5" />
                Finanzas y Caja
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <Link
              href="/security"
              className="flex items-center justify-between gap-2 px-4 py-2.5 bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/22 text-xs font-medium rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm hover:border-[#832158] hover:text-[#832158] transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <Settings2 className="h-3.5 w-3.5" />
                Perfil de Seguridad
              </span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </ArchitectPanel>
      </div>

      {/* FILA INFERIOR (12 columnas) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Columna Izquierda (5 cols): Dispositivos y Sesiones Activas */}
        <ArchitectPanel rail="left" className="lg:col-span-5 p-6">
          <div className="flex items-start justify-between gap-3 pb-4 mb-4 border-b border-[#13191B]/12">
            <div>
              <div className="flex items-center gap-2">
                <Laptop className="h-4 w-4 text-[#166088]" />
                <h2 className="text-lg font-semibold text-[#13191B]">
                  Dispositivos y Sesiones Activas
                </h2>
              </div>
              <p className="text-xs text-[#4B555B] mt-0.5 tabular-nums">
                {dashboard.activeSessions.length}{" "}
                {dashboard.activeSessions.length === 1
                  ? "sesión activa en inventario"
                  : "sesiones activas en inventario"}
              </p>
            </div>
            <Link
              href="/security"
              className="text-xs font-semibold text-[#166088] hover:text-[#832158] transition-colors whitespace-nowrap shrink-0"
            >
              Administrar sesiones
            </Link>
          </div>

          {recentSessions.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 text-xs text-[#4B555B]">
              No hay sesiones activas registradas en{" "}
              <span className="font-medium">auth_active_sessions</span>.
            </div>
          ) : (
            <div className="space-y-2.5">
              {recentSessions.map((session) => (
                <div
                  key={session.id}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                    session.is_current
                      ? "bg-[#0D5C54]/8 border-[#0D5C54]/30"
                      : "bg-[#F8F9FA] border-[#13191B]/12"
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#13191B] truncate">
                        {session.device_label}
                      </span>
                      {session.is_current && (
                        <span className="text-[11px] font-semibold text-[#0D5C54]">
                          · Equipo actual
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#4B555B] mt-0.5 tabular-nums">
                      {session.ip_address ?? "Origen local"}
                    </div>
                  </div>
                  <span className="text-xs text-[#788288] tabular-nums whitespace-nowrap shrink-0">
                    {formatDateTime(session.last_active_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </ArchitectPanel>

        {/* Columna Derecha (7 cols): Bitácora Reciente de Accesos */}
        <ArchitectPanel rail="top" className="lg:col-span-7 p-6">
          <div className="flex items-start justify-between gap-3 pb-4 mb-4 border-b border-[#13191B]/12">
            <div>
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#0D5C54]" />
                <h2 className="text-lg font-semibold text-[#13191B]">
                  Bitácora Reciente de Accesos
                </h2>
              </div>
              <p className="text-xs text-[#4B555B] mt-0.5">
                Últimos 5 eventos reales auditados en auth_login_logs.
              </p>
            </div>
            <Link
              href="/security"
              className="text-xs font-semibold text-[#166088] hover:text-[#832158] transition-colors whitespace-nowrap shrink-0"
            >
              Ver historial completo
            </Link>
          </div>

          {recentLogs.length === 0 ? (
            <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 text-xs text-[#4B555B]">
              Aún no hay eventos registrados en la bitácora de auditoría.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#13191B]/12 bg-[#F8F9FA]">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#13191B]/12 text-[#788288]">
                    <th className="py-2.5 px-3.5 font-medium">Método</th>
                    <th className="py-2.5 px-3.5 font-medium">Estado</th>
                    <th className="py-2.5 px-3.5 font-medium">Origen IP</th>
                    <th className="py-2.5 px-3.5 font-medium text-right">
                      Fecha y hora
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#13191B]/10">
                  {recentLogs.map((log) => {
                    const statusMeta = LOG_STATUS_CONFIG[log.status] ?? {
                      label: log.status,
                      colorClass: "text-[#4B555B]",
                    };

                    return (
                      <tr key={log.id} className="hover:bg-white/70">
                        <td className="py-3 px-3.5 font-medium text-[#13191B]">
                          {LOGIN_METHOD_LABELS[log.login_method] ??
                            log.login_method}
                        </td>
                        <td
                          className={`py-3 px-3.5 font-semibold ${statusMeta.colorClass}`}
                        >
                          {statusMeta.label}
                        </td>
                        <td className="py-3 px-3.5 text-[#4B555B] tabular-nums">
                          {log.ip_address ?? "Local"}
                        </td>
                        <td className="py-3 px-3.5 text-right text-[#788288] tabular-nums whitespace-nowrap">
                          {formatDateTime(log.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </ArchitectPanel>
      </div>
    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
      <Suspense
        fallback={
          <ArchitectPanel rail="left" className="p-8 text-sm text-[#4B555B]">
            Cargando centro de comando y telemetría de seguridad...
          </ArchitectPanel>
        }
      >
        <AdminOverviewContent />
      </Suspense>
    </div>
  );
}
