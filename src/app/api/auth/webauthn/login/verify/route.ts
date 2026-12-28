import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  verifyAuthenticationResponse,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import { createAdminSupabase } from "@/core/supabase/admin";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import {
  SupabaseAuthAdapter,
  extractServerRequestMeta,
} from "@/modules/auth-rbac/adapters/supabase.adapter";
import {
  PASSKEY_AMR_COOKIE,
  WEBAUTHN_CHALLENGE_COOKIE,
  getWebAuthnRpInfo,
  signWebAuthnPayload,
  verifyWebAuthnPayload,
  type PasskeyAmrPayload,
  type WebAuthnChallengePayload,
} from "@/modules/auth-rbac/server/webauthn-helpers";

interface LoginVerifyBody {
  response?: AuthenticationResponseJSON;
}

export async function POST(request: Request) {
  const meta = await extractServerRequestMeta();
  const adminSupabase = createAdminSupabase();

  try {
    const body = (await request.json().catch(() => null)) as LoginVerifyBody | null;
    if (!body?.response?.id) {
      return NextResponse.json(
        { error: "Respuesta de autenticación WebAuthn incompleta." },
        { status: 400 }
      );
    }

    const cookieStore = await cookies();
    const challengeToken = cookieStore.get(WEBAUTHN_CHALLENGE_COOKIE)?.value;
    const challengePayload =
      await verifyWebAuthnPayload<WebAuthnChallengePayload>(challengeToken);

    if (!challengePayload || challengePayload.flow !== "login") {
      return NextResponse.json(
        {
          error:
            "El desafío de autenticación expiró o no es válido. Intenta nuevamente.",
        },
        { status: 400 }
      );
    }

    const { data: credRow, error: credError } = await adminSupabase
      .from("auth_webauthn_credentials")
      .select("id, user_id, credential_id, public_key, counter, transports")
      .eq("credential_id", body.response.id)
      .maybeSingle();

    if (credError || !credRow) {
      await adminSupabase.from("auth_login_logs").insert({
        user_id: null,
        identifier: body.response.id,
        login_method: "PASSKEY_WEBAUTHN",
        status: "FAILED",
        ip_address: meta.ipAddress,
        user_agent: meta.userAgent,
        failure_reason: "Passkey no reconocido en auth_webauthn_credentials",
      });

      return NextResponse.json(
        { error: "El Passkey seleccionado no está registrado en este entorno." },
        { status: 401 }
      );
    }

    if (
      AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
      (!AUTH_CONFIG.allowedAdminUid ||
        credRow.user_id !== AUTH_CONFIG.allowedAdminUid)
    ) {
      await adminSupabase.from("auth_login_logs").insert({
        user_id: credRow.user_id,
        identifier: credRow.user_id,
        login_method: "PASSKEY_WEBAUTHN",
        status: "UNAUTHORIZED_UID",
        ip_address: meta.ipAddress,
        user_agent: meta.userAgent,
        failure_reason: "Identidad fuera de política STRICT_SINGLE_ADMIN",
      });

      return NextResponse.json(
        {
          error:
            "Acceso denegado: este dispositivo no pertenece al administrador autorizado.",
        },
        { status: 403 }
      );
    }

    if (typeof credRow.public_key !== "string" || credRow.public_key.length === 0) {
      return NextResponse.json(
        {
          error:
            "Este Passkey no contiene llave pública compatible. Vuelve a vincularlo desde Perfil y Seguridad.",
        },
        { status: 400 }
      );
    }

    const { rpID, expectedOrigin, isSecure } = getWebAuthnRpInfo(request);

    const verification = await verifyAuthenticationResponse({
      response: body.response,
      expectedChallenge: challengePayload.challenge,
      expectedOrigin,
      expectedRPID: rpID,
      credential: {
        id: credRow.credential_id,
        publicKey: new Uint8Array(Buffer.from(credRow.public_key, "base64url")),
        counter: Number(credRow.counter ?? 0),
        transports: Array.isArray(credRow.transports)
          ? credRow.transports.filter((t): t is string => typeof t === "string")
          : undefined,
      },
      requireUserVerification: false,
    });

    if (!verification.verified) {
      await adminSupabase.from("auth_login_logs").insert({
        user_id: credRow.user_id,
        identifier: credRow.user_id,
        login_method: "PASSKEY_WEBAUTHN",
        status: "FAILED",
        ip_address: meta.ipAddress,
        user_agent: meta.userAgent,
        failure_reason: "Firma criptográfica WebAuthn inválida",
      });

      return NextResponse.json(
        { error: "No se pudo verificar la firma biométrica del Passkey." },
        { status: 401 }
      );
    }

    await adminSupabase
      .from("auth_webauthn_credentials")
      .update({
        counter: verification.authenticationInfo.newCounter,
        last_used_at: new Date().toISOString(),
      })
      .eq("id", credRow.id);

    // Emitir sesión SSR real de Supabase mediante enlace mágico interno + verifyOtp en servidor
    const { data: userData, error: adminUserError } =
      await adminSupabase.auth.admin.getUserById(credRow.user_id);

    const email = userData?.user?.email;
    if (adminUserError || !email) {
      return NextResponse.json(
        {
          error:
            "No se pudo resolver el correo administrativo asociado al Passkey.",
        },
        { status: 500 }
      );
    }

    const { data: linkData, error: linkError } =
      await adminSupabase.auth.admin.generateLink({
        type: "magiclink",
        email,
      });

    const hashedToken = linkData?.properties?.hashed_token;
    if (linkError || !hashedToken) {
      return NextResponse.json(
        {
          error:
            linkError?.message ??
            "No se pudo emitir el token de sesión interna para el Passkey.",
        },
        { status: 500 }
      );
    }

    const supabase = await createServerSupabase();
    const { data: sessionData, error: otpError } =
      await supabase.auth.verifyOtp({
        token_hash: hashedToken,
        type: "magiclink",
      });

    if (otpError || !sessionData.session || !sessionData.user) {
      return NextResponse.json(
        {
          error:
            otpError?.message ??
            "No se pudo establecer la sesión SSR tras validar el Passkey.",
        },
        { status: 500 }
      );
    }

    const adapter = new SupabaseAuthAdapter();
    await adapter.touchActiveSession(sessionData.user.id, meta);

    await adminSupabase.from("auth_login_logs").insert({
      user_id: sessionData.user.id,
      identifier: email,
      login_method: "PASSKEY_WEBAUTHN",
      status: "SUCCESS",
      ip_address: meta.ipAddress,
      user_agent: meta.userAgent,
      failure_reason: null,
    });

    const passkeyAmrPayload: PasskeyAmrPayload = {
      uid: sessionData.user.id,
      amr: "webauthn",
      exp: Date.now() + 12 * 60 * 60_000,
    };
    const signedPasskeyAmr = await signWebAuthnPayload(passkeyAmrPayload);

    const res = NextResponse.json({
      verified: true,
      userId: sessionData.user.id,
      email,
    });
    res.cookies.delete(WEBAUTHN_CHALLENGE_COOKIE);
    res.cookies.set(PASSKEY_AMR_COOKIE, signedPasskeyAmr, {
      httpOnly: true,
      sameSite: "lax",
      secure: isSecure,
      path: "/",
      maxAge: 12 * 60 * 60,
    });

    return res;
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Error inesperado al verificar el inicio de sesión con Passkey.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
