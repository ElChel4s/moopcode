import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { AUTH_CONFIG } from "@/modules/auth-rbac/config";
import {
  PASSKEY_AMR_COOKIE,
  verifyWebAuthnPayload,
  type PasskeyAmrPayload,
} from "@/modules/auth-rbac/server/webauthn-helpers";

const ADMIN_PUBLIC_PREFIXES = [
  "/api/license",
  "/api/telemetry",
  "/api/auth/webauthn/login",
  "/portal",
  "/login/recovery",
  "/login/reset-password",
  "/auth/callback",
] as const;

interface SupabaseJwtClaims {
  aal?: string;
  amr?: Array<string | { method?: string }>;
}

function normalizeHost(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");
}

function isLocalHostname(host: string): boolean {
  return (
    !host ||
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host.endsWith(".localhost")
  );
}

function isAdminPublicRoute(pathname: string): boolean {
  return ADMIN_PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function isApiRoute(pathname: string): boolean {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function isPublicQuoterEndpoint(pathname: string): boolean {
  return (
    pathname === "/api/public/quoter" || pathname === "/api/public/quotes"
  );
}

/**
 * Decodifica el payload del access_token JWT emitido por Supabase Auth
 * sin realizar una petición HTTPS extra desde el borde de enrutamiento.
 */
function decodeJwtClaims(accessToken: string): SupabaseJwtClaims {
  try {
    const parts = accessToken.split(".");
    if (parts.length < 2) return {};
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const json = atob(padded);
    return JSON.parse(json) as SupabaseJwtClaims;
  } catch {
    return {};
  }
}

/**
 * Guardia perimetral con aislamiento estricto por dominio (PUBLIC_DOMAIN vs ADMIN_DOMAIN):
 * - En PUBLIC_DOMAIN (compat: PUBLIC_SITE_HOST): permite únicamente `/`, recursos estáticos
 *   y `POST /api/public/quoter` + `POST /api/public/quotes`. Todo lo demás devuelve 404 Not Found.
 * - En ADMIN_DOMAIN (compat: ADMIN_SITE_HOST): redirige `/` al inicio del panel interno (`/dashboard`),
 *   oculta endpoints públicos (404) y exige autenticación en todas las rutas del panel y `/api/admin/*`.
 * - En localhost / desarrollo: permite probar tanto la landing pública como el panel interno.
 */
export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestHost = normalizeHost(
    request.headers.get("x-forwarded-host") || request.headers.get("host")
  );
  const publicHost = normalizeHost(
    process.env.PUBLIC_DOMAIN || process.env.PUBLIC_SITE_HOST
  );
  const adminHost = normalizeHost(
    process.env.ADMIN_DOMAIN || process.env.ADMIN_SITE_HOST
  );
  const isLocal = isLocalHostname(requestHost);

  const isPublicSiteHost =
    !isLocal &&
    Boolean(publicHost) &&
    (requestHost === publicHost || requestHost === `www.${publicHost}`);

  const isAdminSiteHost =
    !isLocal && Boolean(adminHost) && requestHost === adminHost;

  // 1. Aislamiento total para el dominio público (moopcode.com)
  if (isPublicSiteHost) {
    if (pathname === "/") {
      return NextResponse.next({ request });
    }
    if (isPublicQuoterEndpoint(pathname) && request.method === "POST") {
      return NextResponse.next({ request });
    }
    return new NextResponse("Not Found", { status: 404 });
  }

  // 2. En dominio admin dedicado, no exponer los endpoints públicos
  if (isAdminSiteHost && isPublicQuoterEndpoint(pathname)) {
    return new NextResponse("Not Found", { status: 404 });
  }

  // 3. En localhost / desarrollo sin host público dedicado: permitir landing `/` y endpoints públicos
  if (!isAdminSiteHost) {
    if (pathname === "/" || isPublicQuoterEndpoint(pathname)) {
      return NextResponse.next({ request });
    }
  }

  // 4. Rutas públicas controladas del Control Plane (licencias, telemetría, portal cliente, auth recovery)
  if (isAdminPublicRoute(pathname)) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const redirectWithCookies = (targetPath: string) => {
    const url = request.nextUrl.clone();
    url.pathname = targetPath;
    url.search = "";
    const redirectResponse = NextResponse.redirect(url);
    supabaseResponse.cookies.getAll().forEach((cookie) => {
      redirectResponse.cookies.set(cookie);
    });
    return redirectResponse;
  };

  const jsonUnauthorized = (message: string) =>
    NextResponse.json({ ok: false, error: message }, { status: 401 });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabasePublishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabasePublishableKey) {
    if (isApiRoute(pathname)) {
      return jsonUnauthorized("Configuración de autenticación no disponible.");
    }
    return pathname === "/login"
      ? supabaseResponse
      : redirectWithCookies("/login");
  }

  const supabase = createServerClient(supabaseUrl, supabasePublishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
        Object.entries(headers).forEach(([key, value]) =>
          supabaseResponse.headers.set(key, value)
        );
      },
    },
  });

  const {
    data: { session },
    error: sessionError,
  } = await supabase.auth.getSession();

  const user = session?.user ?? null;
  const allowedAdminUid = process.env.MOOPCODE_ADMIN_UID;
  const isAuthorizedAdmin = Boolean(
    !sessionError && user && allowedAdminUid && user.id === allowedAdminUid
  );

  if (!isAuthorizedAdmin) {
    if (isApiRoute(pathname)) {
      return jsonUnauthorized("Sesión administrativa requerida.");
    }
    if (pathname === "/login") {
      return supabaseResponse;
    }
    return redirectWithCookies("/login");
  }

  const claims = session?.access_token
    ? decodeJwtClaims(session.access_token)
    : {};
  const currentLevel = (claims.aal ?? "aal1").toLowerCase();

  const sessionFactors = (
    user as { factors?: Array<{ status?: string }> } | null
  )?.factors;
  const hasVerifiedMfaFactor = Boolean(
    Array.isArray(sessionFactors) &&
      sessionFactors.some((factor) => factor.status === "verified")
  );
  const nextLevel = hasVerifiedMfaFactor ? "aal2" : currentLevel;

  const amrMethods = (claims.amr ?? []).map((entry) =>
    typeof entry === "string"
      ? entry.toLowerCase()
      : String(entry.method ?? "").toLowerCase()
  );

  const passkeyCookie = request.cookies.get(PASSKEY_AMR_COOKIE)?.value;
  const verifiedPasskeyAmr =
    await verifyWebAuthnPayload<PasskeyAmrPayload>(passkeyCookie);

  const authenticatedViaPasskey =
    amrMethods.some(
      (method) => method.includes("webauthn") || method.includes("passkey")
    ) ||
    Boolean(
      verifiedPasskeyAmr &&
        user &&
        verifiedPasskeyAmr.uid === user.id &&
        verifiedPasskeyAmr.amr === "webauthn"
    );

  const bypassTotpForOptionalPasskey =
    AUTH_CONFIG.mfaPolicy === "OPTIONAL" && authenticatedViaPasskey;

  const requiresMfaCompletion = Boolean(
    nextLevel === "aal2" &&
      currentLevel !== "aal2" &&
      !bypassTotpForOptionalPasskey
  );

  if (requiresMfaCompletion) {
    if (isApiRoute(pathname)) {
      return jsonUnauthorized("Verificación 2FA requerida.");
    }
    if (pathname === "/login") {
      return supabaseResponse;
    }
    return redirectWithCookies("/login");
  }

  if (pathname === "/login" || (isAdminSiteHost && pathname === "/")) {
    return redirectWithCookies(AUTH_CONFIG.redirectAfterLogin || "/dashboard");
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|woff|woff2|ttf|txt|xml|json)$).*)",
  ],
};
