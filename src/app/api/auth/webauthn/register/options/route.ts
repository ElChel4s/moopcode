import { NextResponse } from "next/server";
import { generateRegistrationOptions } from "@simplewebauthn/server";
import { createAdminSupabase } from "@/core/supabase/admin";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import {
  WEBAUTHN_CHALLENGE_COOKIE,
  getWebAuthnRpInfo,
  signWebAuthnPayload,
  type WebAuthnChallengePayload,
} from "@/modules/auth-rbac/server/webauthn-helpers";

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabase();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json(
        { error: "Debes mantener una sesión activa para registrar un Passkey." },
        { status: 401 }
      );
    }

    if (
      AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
      (!AUTH_CONFIG.allowedAdminUid ||
        user.id !== AUTH_CONFIG.allowedAdminUid)
    ) {
      return NextResponse.json(
        { error: "Identidad no autorizada para registrar Passkeys." },
        { status: 403 }
      );
    }

    const { rpName, rpID, isSecure } = getWebAuthnRpInfo(request);

    const adminSupabase = createAdminSupabase();
    const { data: existingCredentials } = await adminSupabase
      .from("auth_webauthn_credentials")
      .select("credential_id, transports")
      .eq("user_id", user.id);

    const excludeCredentials = (existingCredentials ?? [])
      .filter((row) => typeof row.credential_id === "string")
      .map((row) => ({
        id: row.credential_id as string,
        transports: Array.isArray(row.transports)
          ? row.transports.filter((t): t is string => typeof t === "string")
          : undefined,
      }));

    const options = await generateRegistrationOptions({
      rpName,
      rpID,
      userName: user.email ?? user.id,
      userID: new TextEncoder().encode(user.id),
      userDisplayName: user.email ?? "Administrador MoopCode",
      attestationType: "none",
      excludeCredentials,
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
    });

    const challengePayload: WebAuthnChallengePayload = {
      challenge: options.challenge,
      flow: "register",
      uid: user.id,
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
        : "No se pudieron generar las opciones de registro WebAuthn.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
