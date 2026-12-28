export const WEBAUTHN_CHALLENGE_COOKIE = "moopcode_webauthn_challenge";
export const PASSKEY_AMR_COOKIE = "moopcode_passkey_amr";

export interface WebAuthnChallengePayload {
  challenge: string;
  flow: "register" | "login";
  uid?: string;
  exp: number;
}

export interface PasskeyAmrPayload {
  uid: string;
  amr: "webauthn";
  exp: number;
}

function getSigningSecret(): string {
  const secret =
    process.env.MASTER_VAULT_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) {
    throw new Error(
      "Se requiere MASTER_VAULT_KEY o SUPABASE_SERVICE_ROLE_KEY para firmar tokens WebAuthn."
    );
  }
  return secret;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const base64 = padded + "=".repeat(padLen);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  return globalThis.crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

export async function signWebAuthnPayload<T extends object>(
  payload: T
): Promise<string> {
  const encoder = new TextEncoder();
  const payloadBytes = encoder.encode(JSON.stringify(payload));
  const payloadPart = toBase64Url(payloadBytes);

  const key = await importHmacKey(getSigningSecret());
  const sigBuffer = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(payloadPart)
  );
  const sigPart = toBase64Url(new Uint8Array(sigBuffer));
  return `${payloadPart}.${sigPart}`;
}

export async function verifyWebAuthnPayload<T extends { exp?: number }>(
  token: string | undefined
): Promise<T | null> {
  if (!token || !token.includes(".")) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }

  const [payloadPart, sigPart] = parts;
  if (!payloadPart || !sigPart) {
    return null;
  }

  try {
    const encoder = new TextEncoder();
    const key = await importHmacKey(getSigningSecret());
    const sigBytes = fromBase64Url(sigPart);
    const sigBuffer = new ArrayBuffer(sigBytes.byteLength);
    new Uint8Array(sigBuffer).set(sigBytes);
    const valid = await globalThis.crypto.subtle.verify(
      "HMAC",
      key,
      sigBuffer,
      encoder.encode(payloadPart)
    );

    if (!valid) {
      return null;
    }

    const decoded = new TextDecoder().decode(fromBase64Url(payloadPart));
    const parsed = JSON.parse(decoded) as T;

    if (typeof parsed.exp === "number" && parsed.exp <= Date.now()) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function getWebAuthnRpInfo(request: Request): {
  rpName: string;
  rpID: string;
  expectedOrigin: string;
  isSecure: boolean;
} {
  const rawHost =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "localhost:3000";
  const host = rawHost.split(",")[0].trim();
  const rpID = host.split(":")[0].toLowerCase();

  const forwardedProto = request.headers.get("x-forwarded-proto");
  const protocol = forwardedProto
    ? forwardedProto.split(",")[0].trim()
    : rpID === "localhost" || rpID === "127.0.0.1"
      ? "http"
      : "https";

  const originHeader = request.headers.get("origin");
  const expectedOrigin = originHeader ?? `${protocol}://${host}`;

  return {
    rpName: "MoopCode Control Plane",
    rpID,
    expectedOrigin,
    isSecure: expectedOrigin.startsWith("https://"),
  };
}
