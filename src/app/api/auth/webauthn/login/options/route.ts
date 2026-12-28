import { NextResponse } from "next/server";
import { generateAuthenticationOptions } from "@simplewebauthn/server";
import { createAdminSupabase } from "@/core/supabase/admin";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import {
  WEBAUTHN_CHALLENGE_COOKIE,
  getWebAuthnRpInfo,
  signWebAuthnPayload,
  type WebAuthnChallengePayload,
} from "@/modules/auth-rbac/server/webauthn-helpers";

export async function POST(request: Request) {
  try {
    const { rpID, isSecure } = getWebAuthnRpInfo(request);

    let allowCredentials:
      | { id: string; transports?: string[] }[]
      | undefined = undefined;

    if (AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN") {
      if (!AUTH_CONFIG.allowedAdminUid) {
        return NextResponse.json(
          { error: "Configuración incompleta: falta MOOPCODE_ADMIN_UID." },
          { status: 500 }
        );
      }

      const adminSupabase = createAdminSupabase();
      const { data: credentials, error: credError } = await adminSupabase
        .from("auth_webauthn_credentials")
        .select("credential_id, transports")
        .eq("user_id", AUTH_CONFIG.allowedAdminUid);

      if (credError) {
        return NextResponse.json(
          { error: "No se pudieron consultar los Passkeys registrados." },
          { status: 500 }
        );
      }

      if (!credentials || credentials.length === 0) {
        return NextResponse.json(
          {
            error:
              "Aún no tienes un Passkey vinculado. Ingresa con contraseña y vincúlalo desde Perfil y Seguridad.",
          },
          { status: 400 }
        );
      }

      allowCredentials = credentials.map((row) => ({
        id: row.credential_id as string,
        transports: Array.isArray(row.transports)
          ? row.transports.filter((t): t is string => typeof t === "string")
          : undefined,
      }));
    }

    const options = await generateAuthenticationOptions({
      rpID,
      allowCredentials,
      userVerification: "preferred",
    });

    const challengePayload: WebAuthnChallengePayload = {
      challenge: options.challenge,
      flow: "login",
      exp: Date.now() + 5 * 60_000,
    };

    const signedChallenge = await signWebAuthnPayload(challengePayload);
    const response = NextResponse.json({ options });

    response.cookies.set(WEBAUTHN_CHALLENGE_COOKIE, signedChallenge, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
      path: "/",
      maxAge: 300,
    });

    return response;
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "No se pudo iniciar la autenticación biométrica.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
