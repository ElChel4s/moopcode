"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  ShieldAlert,
} from "lucide-react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { completePasswordResetAction } from "../actions";

export function ResetPasswordForm() {
  const router = useRouter();

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const result = await completePasswordResetAction({
        newPassword,
        confirmPassword,
      });

      if (!result.success) {
        setError(result.error);
        return;
      }

      setCompleted(true);
      router.refresh();
    } catch {
      setError("No se pudo establecer conexión para actualizar tu contraseña.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <ArchitectPanel rail="left" className="w-full p-7 sm:p-9">
      <header className="mb-7 border-b border-[#13191B]/12 pb-5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#4B555B]">
          <span>MoopCode Control Plane</span>
          <span className="text-[#0D5C54]">Sesión de restablecimiento</span>
        </div>

        <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#13191B]">
          Definir Nueva Contraseña
        </h1>
        <p className="mt-1.5 text-xs sm:text-sm text-[#4B555B]">
          Establece una clave administrativa segura de al menos 10 caracteres.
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

      {completed ? (
        <div className="space-y-5">
          <div className="rounded-xl border border-[#0D5C54]/25 bg-[#0D5C54]/10 p-4 text-xs sm:text-sm text-[#0D5C54]">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>Contraseña actualizada correctamente</span>
            </div>
            <p className="mt-1.5 text-[#4B555B]">
              Tu credencial administrativa fue renovada. Ya puedes continuar al
              Plano de Control.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              router.push("/dashboard");
              router.refresh();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm bg-[#832158] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-95"
          >
            Ir al Plano de Control
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label
              htmlFor="reset-new-password"
              className="mb-1.5 block text-xs font-medium text-[#4B555B]"
            >
              Nueva contraseña
            </label>
            <input
              id="reset-new-password"
              name="newPassword"
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              disabled={isLoading}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mínimo 10 caracteres"
              className="w-full rounded-xl border border-[#13191B]/20 bg-[#F8F9FA] px-3.5 py-2.5 text-sm text-[#13191B] placeholder-[#788288] transition-colors focus:border-[#832158] focus:outline-none disabled:opacity-60"
            />
          </div>

          <div>
            <label
              htmlFor="reset-confirm-password"
              className="mb-1.5 block text-xs font-medium text-[#4B555B]"
            >
              Confirmar nueva contraseña
            </label>
            <input
              id="reset-confirm-password"
              name="confirmPassword"
              type="password"
              required
              minLength={10}
              autoComplete="new-password"
              disabled={isLoading}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repite tu nueva contraseña"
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
                Guardando contraseña...
              </>
            ) : (
              <>
                <KeyRound className="h-4 w-4" />
                Guardar nueva contraseña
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
