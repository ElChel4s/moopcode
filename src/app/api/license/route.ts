import { NextResponse, type NextRequest } from "next/server";
import { createAdminSupabase } from "@/core/supabase/admin";

type DbServiceStatus =
  | "TRIAL"
  | "ACTIVE"
  | "WARNING_DUE"
  | "SUSPENDED_UNPAID"
  | "CANCELLED";

type LicenseResponseStatus = "ACTIVE" | "WARNING_DUE" | "SUSPENDED_UNPAID";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function mapServiceStatusToLicense(
  serviceStatus: DbServiceStatus
): LicenseResponseStatus {
  if (
    serviceStatus === "SUSPENDED_UNPAID" ||
    serviceStatus === "CANCELLED"
  ) {
    return "SUSPENDED_UNPAID";
  }
  if (serviceStatus === "WARNING_DUE") {
    return "WARNING_DUE";
  }
  return "ACTIVE";
}

function buildPublicOrigin(request: NextRequest): string {
  const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configuredOrigin) {
    return configuredOrigin.replace(/\/+$/, "");
  }

  const forwardedHost = request.headers.get("x-forwarded-host");
  const host = forwardedHost ?? request.headers.get("host");
  const protocol =
    request.headers.get("x-forwarded-proto") ??
    (host?.startsWith("localhost") ? "http" : "https");

  return host ? `${protocol}://${host}` : "";
}

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const clientCode = (
      searchParams.get("client_code") ??
      searchParams.get("clientCode") ??
      request.headers.get("x-moopcode-client") ??
      ""
    ).trim();
    const domain = (searchParams.get("domain") ?? "").trim().toLowerCase();
    const portalToken = (
      searchParams.get("token") ??
      searchParams.get("portal_token") ??
      ""
    ).trim();

    if (!clientCode && !domain && !portalToken) {
      return NextResponse.json(
        {
          error:
            "Especifica ?client_code=..., ?domain=... o ?token=... para consultar la licencia.",
        },
        { status: 400 }
      );
    }

    const adminSupabase = createAdminSupabase();
    let query = adminSupabase
      .from("clients_registry")
      .select(
        "client_code, service_status, suspension_message, portal_access_token, updated_at"
      );

    if (clientCode) {
      query = query.eq("client_code", clientCode);
    } else if (portalToken) {
      if (!UUID_REGEX.test(portalToken)) {
        return NextResponse.json(
          { error: "Formato de token de portal inválido." },
          { status: 400 }
        );
      }
      query = query.eq("portal_access_token", portalToken);
    } else {
      query = query.eq("app_domain", domain);
    }

    const { data, error } = await query.maybeSingle();

    if (error) {
      return NextResponse.json(
        { error: "Error al consultar el registro de licencias." },
        { status: 500 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { error: "Cliente no encontrado para los parámetros proporcionados." },
        { status: 404 }
      );
    }

    const dbStatus = data.service_status as DbServiceStatus;
    const licenseStatus = mapServiceStatusToLicense(dbStatus);
    const origin = buildPublicOrigin(request);
    const portalUrl = origin
      ? `${origin}/portal/${data.portal_access_token}`
      : `/portal/${data.portal_access_token}`;

    const message =
      licenseStatus === "ACTIVE"
        ? dbStatus === "TRIAL"
          ? "Entorno de prueba activo y verificado."
          : "Licencia activa y verificada."
        : data.suspension_message?.trim() ||
          "Servicio pausado por mantenimiento de suscripción. Contacte a soporte para reactivar.";

    return NextResponse.json(
      {
        client_code: data.client_code,
        service_status: dbStatus,
        status: licenseStatus,
        message,
        portal_url: portalUrl,
        updated_at: data.updated_at,
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch {
    return NextResponse.json(
      { error: "Error interno del verificador de licencia." },
      { status: 500 }
    );
  }
}
