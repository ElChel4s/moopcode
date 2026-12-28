"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldAlert,
  ShieldCheck,
  KeyRound,
  Loader2,
  ArrowLeft,
  Fingerprint,
} from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { AUTH_CONFIG } from "../config";
import { signInWithBrowserPasskey } from "../client/webauthn.client";
import {
  loginAction,
  verifyMfaAction,
} from "../actions";

export function LoginForm() {
  const router = useRouter();

  const [step, setStep] = useState<"credentials" | "mfa">("credentials");
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [factorId, setFactorId] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPasskeyEnabled =
    AUTH_CONFIG.loginMethods.includes("PASSKEY_WEBAUTHN");
  const isBusy = isLoading || isPasskeyLoading;

  async function handlePasskeySignIn() {
    setError(null);
    setIsPasskeyLoading(true);

    try {
      const clientResult = await signInWithBrowserPasskey();
      if (!clientResult.success) {
        setError(clientResult.error);
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("No se pudo completar la autenticación biométrica con Passkey.");
    } finally {
      setIsPasskeyLoading(false);
    }
  }

  async function handleCredentialsSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const result = await loginAction({
        identifier: identifier.trim(),
        password,
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      if (result.requiresMfa) {
        setFactorId(result.factorId);
        setTotpCode("");
        setStep("mfa");
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("No se pudo establecer conexión para validar las credenciales.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleMfaSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const result = await verifyMfaAction({
        factorId,
        code: totpCode.trim(),
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("No se pudo establecer conexión para verificar el código.");
    } finally {
      setIsLoading(false);
    }
  }

  function handleResetToCredentials() {
    setStep("credentials");
    setFactorId("");
    setTotpCode("");
    setError(null);
  }

  return (
    <ArchitectPanel rail="left" className="w-full p-7 sm:p-9">
      <header className="mb-7 border-b border-[#13191B]/12 pb-5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#4B555B]">
          <span>MoopCode Control Plane</span>
          <span className="text-[#0D5C54]">Acceso único autorizado</span>
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#13191B]">
          {step === "credentials"
            ? "Ingreso al Plano de Control"
            : "Verificación en Dos Pasos"}
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-[#4B555B] tabular-nums">
          {step === "credentials"
            ? "Paso 1 de 2 · Credenciales administrativas."
            : "Paso 2 de 2 · Código de aplicación autenticadora."}
        </p>
      </header>

      {error && (
        <div
          role="alert"
          className="mb-6 flex items-start gap-3 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm border border-[#832158]/30 bg-[#832158]/10 px-4 py-3 text-xs text-[#832158]"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#832158]" />
          <span className="leading-relaxed font-medium">{error}</span>
        </div>
      )}

      {step === "credentials" ? (
        <form onSubmit={handleCredentialsSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="identifier"
              className="mb-1.5 block text-xs font-medium text-[#4B555B]"
            >
              Correo electrónico o usuario
            </label>
            <input
              id="identifier"
              name="identifier"
              type="text"
              required
              autoComplete="username webauthn"
              disabled={isBusy}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="administrador@moopcode.com"
              className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <label
                htmlFor="password"
                className="block text-xs font-medium text-[#4B555B]"
              >
                Contraseña
              </label>
              <Link
                href="/login/recovery"
                className="text-xs font-medium text-[#166088] hover:text-[#832158] transition-colors"
              >
                ¿Olvidaste tu contraseña?
              </Link>
            </div>
            <input
              id="password"
              name="password"
              type="password"
              required
              minLength={8}
              autoComplete="current-password"
              disabled={isBusy}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Ingresa tu contraseña"
              className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="flex w-full items-center justify-center gap-2 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm bg-[#832158] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Validando identidad...
              </>
            ) : (
              <>
                <KeyRound className="h-4 w-4" />
                Continuar
              </>
            )}
          </button>

          {isPasskeyEnabled && (
            <div className="pt-2">
              <div className="relative mb-4 flex items-center justify-center">
                <div className="h-px w-full bg-[#13191B]/12" />
                <span className="bg-[#F2F4F5] px-3 text-[11px] font-medium text-[#788288] whitespace-nowrap">
                  o acceso biométrico
                </span>
                <div className="h-px w-full bg-[#13191B]/12" />
              </div>

              <button
                type="button"
                disabled={isBusy}
                onClick={handlePasskeySignIn}
                className="flex w-full items-center justify-center gap-2.5 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm border border-[#13191B]/25 bg-[#F8F9FA] px-4 py-2.5 text-sm font-medium text-[#13191B] transition-colors hover:border-[#166088] hover:text-[#166088] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isPasskeyLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#166088]" />
                    Verificando biometría...
                  </>
                ) : (
                  <>
                    <Fingerprint className="h-4 w-4 text-[#166088]" />
                    Ingresar con Passkey de este dispositivo
                  </>
                )}
              </button>
            </div>
          )}
        </form>
      ) : (
        <form onSubmit={handleMfaSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="totp-code"
              className="mb-1.5 block text-xs font-medium text-[#4B555B]"
            >
              Código de verificación de 6 dígitos
            </label>
            <input
              id="totp-code"
              name="totpCode"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              autoFocus
              autoComplete="one-time-code"
              disabled={isLoading}
              value={totpCode}
              onChange={(e) =>
                setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="000000"
              className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-4 py-3 text-center font-display text-xl font-semibold tracking-[0.45em] text-[#13191B] tabular-nums placeholder-[#788288]/60 transition-colors focus:border-[#832158] focus:outline-none disabled:opacity-60"
            />
          </div>

          <div className="flex flex-col gap-3">
            <button
              type="submit"
              disabled={isLoading || totpCode.length !== 6}
              className="flex w-full items-center justify-center gap-2 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm bg-[#832158] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Verificando código...
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  Verificar acceso
                </>
              )}
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={handleResetToCredentials}
              className="flex w-full items-center justify-center gap-2 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm border border-[#13191B]/20 bg-[#F8F9FA] px-4 py-2.5 text-xs font-medium text-[#4B555B] transition-colors hover:border-[#13191B]/35 hover:text-[#13191B] disabled:opacity-60"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Volver al paso anterior
            </button>
          </div>
        </form>
      )}
    </ArchitectPanel>
  );
}
