import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
  verifyRegistrationResponse,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { createAdminSupabase } from "@/core/supabase/admin";
import { createServerSupabase } from "@/core/supabase/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import { extractServerRequestMeta } from "@/modules/auth-rbac/adapters/supabase.adapter";
import {
  WEBAUTHN_CHALLENGE_COOKIE,
  getWebAuthnRpInfo,
  verifyWebAuthnPayload,
  type WebAuthnChallengePayload,
} from "@/modules/auth-rbac/server/webauthn-helpers";

interface RegisterVerifyBody {
  response?: RegistrationResponseJSON;
  friendlyName?: string;
  deviceType?: string | null;
}

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabase();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      return NextResponse.json(
        { error: "Sesión expirada. Inicia sesión nuevamente." },
        { status: 401 }
      );
    }

    if (
      AUTH_CONFIG.deploymentMode === "STRICT_SINGLE_ADMIN" &&
      (!AUTH_CONFIG.allowedAdminUid ||
        user.id !== AUTH_CONFIG.allowedAdminUid)
    ) {
      return NextResponse.json(
        { error: "Identidad no autorizada." },
        { status: 403 }
      );
    }

    const body = (await request.json().catch(() => null)) as RegisterVerifyBody | null;
    if (!body?.response) {
      return NextResponse.json(
        { error: "Respuesta WebAuthn incompleta." },
        { status: 400 }
      );
    }

    const cookieStore = await cookies();
    const challengeToken = cookieStore.get(WEBAUTHN_CHALLENGE_COOKIE)?.value;
    const challengePayload =
      await verifyWebAuthnPayload<WebAuthnChallengePayload>(challengeToken);

    if (
      !challengePayload ||
      challengePayload.flow !== "register" ||
      challengePayload.uid !== user.id
    ) {
      return NextResponse.json(
        {
          error:
            "El desafío de registro expiró o no es válido. Intenta nuevamente.",
        },
        { status: 400 }
      );
    }

    const { rpID, expectedOrigin } = getWebAuthnRpInfo(request);

    const verification = await verifyRegistrationResponse({
      response: body.response,
      expectedChallenge: challengePayload.challenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: false,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json(
        { error: "No se pudo verificar la firma criptográfica del Passkey." },
        { status: 400 }
      );
    }

    const { credential } = verification.registrationInfo;
    const publicKeyBase64Url = Buffer.from(credential.publicKey).toString(
      "base64url"
    );
    const transports =
      credential.transports ?? body.response.response.transports ?? [];

    const friendlyName =
      typeof body.friendlyName === "string" &&
      body.friendlyName.trim().length >= 2
        ? body.friendlyName.trim().slice(0, 120)
        : "Dispositivo principal";

    const deviceType =
      typeof body.deviceType === "string" && body.deviceType.trim().length > 0
        ? body.deviceType.trim().slice(0, 120)
        : verification.registrationInfo.credentialDeviceType;

    const adminSupabase = createAdminSupabase();
    const nowIso = new Date().toISOString();

    const { data: saved, error: saveError } = await adminSupabase
      .from("auth_webauthn_credentials")
      .upsert(
        {
          user_id: user.id,
          credential_id: credential.id,
          public_key: publicKeyBase64Url,
          counter: credential.counter,
          transports,
          friendly_name: friendlyName,
          device_type: deviceType,
          last_used_at: nowIso,
        },
        { onConflict: "credential_id" }
      )
      .select(
        "id, user_id, credential_id, public_key, counter, friendly_name, device_type, transports, last_used_at, created_at"
      )
      .single();

    if (saveError || !saved) {
      return NextResponse.json(
        {
          error:
            saveError?.message ??
            "No se pudo guardar el Passkey en auth_webauthn_credentials.",
        },
        { status: 500 }
      );
    }

    const meta = await extractServerRequestMeta();
    await adminSupabase.from("auth_login_logs").insert({
      user_id: user.id,
      identifier: user.email ?? user.id,
      login_method: "PASSKEY_WEBAUTHN",
      status: "PASSKEY_REGISTERED",
      ip_address: meta.ipAddress,
      user_agent: meta.userAgent,
      failure_reason: null,
    });

    const res = NextResponse.json({
      verified: true,
      credential: saved,
    });
    res.cookies.delete(WEBAUTHN_CHALLENGE_COOKIE);
    return res;
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Error al verificar el registro del Passkey.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
