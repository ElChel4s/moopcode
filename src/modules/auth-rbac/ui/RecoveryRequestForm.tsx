"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Mail,
  ShieldAlert,
} from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { sendPasswordRecoveryEmailAction } from "../actions";

export function RecoveryRequestForm() {
  const searchParams = useSearchParams();
  const hasInvalidLinkError = searchParams.get("error") === "invalid_link";

  const [email, setEmail] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(
    hasInvalidLinkError
      ? "El enlace de recuperación no es válido o ha expirado. Solicita uno nuevo."
      : null
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const result = await sendPasswordRecoveryEmailAction(email.trim());
      if (!result.success) {
        setError(result.error);
        return;
      }

      setSent(true);
    } catch {
      setError("No se pudo procesar la solicitud de recuperación.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <ArchitectPanel rail="left" className="w-full p-7 sm:p-9">
      <header className="mb-7 border-b border-[#13191B]/12 pb-5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#4B555B]">
          <span>MoopCode Control Plane</span>
          <span className="text-[#166088]">Recuperación de acceso</span>
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#13191B]">
          Recuperar Contraseña
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-[#4B555B]">
          Enviaremos un enlace temporal seguro a tu correo administrativo para
          establecer una nueva clave.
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

      {sent ? (
        <div className="space-y-6">
          <div className="rounded-xl border border-[#0D5C54]/25 bg-[#0D5C54]/10 p-4 text-xs sm:text-sm text-[#0D5C54]">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Enlace de recuperación enviado</span>
            </div>
            <p className="mt-1.5 text-[#4B555B]">
              Revisa la bandeja de entrada de{" "}
              <strong className="text-[#13191B]">{email.trim()}</strong> y abre
              el enlace recibido para definir tu nueva contraseña.
            </p>
          </div>

          <Link
            href="/login"
            className="flex w-full items-center justify-center gap-2 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm border border-[#13191B]/20 bg-[#F8F9FA] px-4 py-2.5 text-xs font-medium text-[#13191B] transition-colors hover:border-[#832158] hover:text-[#832158]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al inicio de sesión
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="recovery-email"
              className="mb-1.5 block text-xs font-medium text-[#4B555B]"
            >
              Correo electrónico registrado
            </label>
            <input
              id="recovery-email"
              name="email"
              type="email"
              required
              autoComplete="email"
              disabled={isLoading}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="administrador@moopcode.com"
              className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading}
            className="flex w-full items-center justify-center gap-2 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm bg-[#832158] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Enviando enlace...
              </>
            ) : (
              <>
                <Mail className="h-4 w-4" />
                Enviar enlace de recuperación
              </>
            )}
          </button>

          <Link
            href="/login"
            className="flex w-full items-center justify-center gap-2 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm border border-[#13191B]/20 bg-[#F8F9FA] px-4 py-2.5 text-xs font-medium text-[#4B555B] transition-colors hover:border-[#13191B]/35 hover:text-[#13191B]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver al inicio de sesión
          </Link>
        </form>
      )}
    </ArchitectPanel>
  );
}
