"use client";

import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnError,
} from "@simplewebauthn/browser";
import type { AuthWebAuthnCredential } from "../domain/types";

export interface BrowserPasskeyEnrollResult {
  success: true;
  credential: AuthWebAuthnCredential;
}

export interface BrowserPasskeyErrorResult {
  success: false;
  error: string;
}

export interface BrowserPasskeySignInSuccess {
  success: true;
  userId: string;
  email: string | null;
}

export function isBrowserPasskeySupported(): boolean {
  return typeof window !== "undefined" && browserSupportsWebAuthn();
}

function detectBrowserDeviceType(): string {
  if (typeof navigator === "undefined") {
    return "Autenticador WebAuthn";
  }

  const ua = navigator.userAgent;
  if (/Windows/i.test(ua)) return "Windows Hello";
  if (/iPhone|iPad|iPod/i.test(ua)) return "Face ID / Touch ID (iOS)";
  if (/Macintosh|Mac OS X/i.test(ua)) return "Touch ID (macOS)";
  if (/Android/i.test(ua)) return "Biometría Android";
  if (/Linux/i.test(ua)) return "Autenticador Linux";
  return "Autenticador de plataforma";
}

function mapSimpleWebAuthnError(err: unknown, fallbackMessage: string): string {
  if (err instanceof WebAuthnError) {
    if (
      err.code === "ERROR_CEREMONY_ABORTED" ||
      err.name === "NotAllowedError" ||
      err.name === "AbortError"
    ) {
      return "Operación cancelada. No se completó la verificación biométrica o de Windows Hello.";
    }
    if (
      err.code === "ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED" ||
      err.name === "InvalidStateError"
    ) {
      return "Este dispositivo ya tiene un Passkey vinculado para esta cuenta.";
    }
    if (err.name === "SecurityError") {
      return "El dominio actual no permite WebAuthn. Verifica estar usando HTTPS o localhost.";
    }
  }

  if (err && typeof err === "object") {
    const errObj = err as { name?: string; message?: string };
    if (errObj.name === "NotAllowedError" || errObj.name === "AbortError") {
      return "Cancelaste la solicitud biométrica o expiró el tiempo de espera en tu dispositivo.";
    }
    if (errObj.name === "InvalidStateError") {
      return "Este dispositivo ya cuenta con un Passkey registrado.";
    }
    if (errObj.name === "SecurityError") {
      return "El dominio actual no es válido para WebAuthn.";
    }
    if (errObj.message && errObj.message.trim().length > 0) {
      return errObj.message;
    }
  }

  return fallbackMessage;
}

export async function enrollBrowserPasskey(
  friendlyName: string
): Promise<BrowserPasskeyEnrollResult | BrowserPasskeyErrorResult> {
  if (!isBrowserPasskeySupported()) {
    return {
      success: false,
      error:
        "Este navegador o dispositivo no soporta Passkeys (WebAuthn). Usa un navegador moderno bajo HTTPS o localhost.",
    };
  }

  const normalizedName = friendlyName.trim() || "Dispositivo principal";

  try {
    const optionsRes = await fetch("/api/auth/webauthn/register/options", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });

    const optionsJson = (await optionsRes.json().catch(() => null)) as {
      options?: Parameters<typeof startRegistration>[0]["optionsJSON"];
      error?: string;
    } | null;

    if (!optionsRes.ok || !optionsJson?.options) {
      return {
        success: false,
        error:
          optionsJson?.error ??
          "No se pudieron obtener las opciones de registro WebAuthn.",
      };
    }

    const registrationResponse = await startRegistration({
      optionsJSON: optionsJson.options,
    });

    const verifyRes = await fetch("/api/auth/webauthn/register/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        response: registrationResponse,
        friendlyName: normalizedName,
        deviceType: detectBrowserDeviceType(),
      }),
    });

    const verifyJson = (await verifyRes.json().catch(() => null)) as {
      verified?: boolean;
      credential?: AuthWebAuthnCredential;
      error?: string;
    } | null;

    if (!verifyRes.ok || !verifyJson?.verified || !verifyJson.credential) {
      return {
        success: false,
        error:
          verifyJson?.error ??
          "No se pudo verificar el registro del Passkey en el servidor.",
      };
    }

    return {
      success: true,
      credential: verifyJson.credential,
    };
  } catch (err) {
    return {
      success: false,
      error: mapSimpleWebAuthnError(
        err,
        "Ocurrió un error al vincular el Passkey en este dispositivo."
      ),
    };
  }
}

export async function signInWithBrowserPasskey(): Promise<
  BrowserPasskeySignInSuccess | BrowserPasskeyErrorResult
> {
  if (!isBrowserPasskeySupported()) {
    return {
      success: false,
      error:
        "Este navegador no admite autenticación biométrica mediante Passkeys (WebAuthn).",
    };
  }

  try {
    const optionsRes = await fetch("/api/auth/webauthn/login/options", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
    });

    const optionsJson = (await optionsRes.json().catch(() => null)) as {
      options?: Parameters<typeof startAuthentication>[0]["optionsJSON"];
      error?: string;
    } | null;

    if (!optionsRes.ok || !optionsJson?.options) {
      return {
        success: false,
        error:
          optionsJson?.error ??
          "No se pudo iniciar la autenticación con Passkey.",
      };
    }

    const assertionResponse = await startAuthentication({
      optionsJSON: optionsJson.options,
    });

    const verifyRes = await fetch("/api/auth/webauthn/login/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        response: assertionResponse,
      }),
    });

    const verifyJson = (await verifyRes.json().catch(() => null)) as {
      verified?: boolean;
      userId?: string;
      email?: string | null;
      error?: string;
    } | null;

    if (!verifyRes.ok || !verifyJson?.verified || !verifyJson.userId) {
      return {
        success: false,
        error:
          verifyJson?.error ??
          "No se pudo verificar el Passkey en el servidor.",
      };
    }

    return {
      success: true,
      userId: verifyJson.userId,
      email: verifyJson.email ?? null,
    };
  } catch (err) {
    return {
      success: false,
      error: mapSimpleWebAuthnError(
        err,
        "No se pudo completar el inicio de sesión con Passkey."
      ),
    };
  }
}
