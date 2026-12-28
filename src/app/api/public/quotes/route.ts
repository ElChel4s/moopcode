import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createAdminSupabase } from "@/core/supabase/admin";
import { computePublicTiers } from "@/lib/publicQuotePdf";
import {
  PUBLIC_QUOTE_PACKAGES,
  type PublicQuotePackage,
} from "@/lib/publicQuotesTypes";
import type { QuoterProposal } from "@/lib/quoterClient";

// =============================================================================
// RATE LIMITING EN MEMORIA (IP POR HORA)
// =============================================================================
const HOURLY_SUBMIT_LIMIT = 10;
const HOUR_MS = 60 * 60 * 1000;
const ipHits = new Map<string, number[]>();

function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - HOUR_MS;
  const fresh = (ipHits.get(ip) ?? []).filter((ts) => ts > windowStart);

  if (fresh.length >= HOURLY_SUBMIT_LIMIT) {
    const oldest = fresh[0] ?? now;
    ipHits.set(ip, fresh);
    return {
      allowed: false,
      retryAfterSec: Math.max(60, Math.ceil((oldest + HOUR_MS - now) / 1000)),
    };
  }

  fresh.push(now);
  ipHits.set(ip, fresh);
  return { allowed: true, retryAfterSec: 0 };
}

function isAllowedOrigin(request: Request): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  const allowed = new Set<string>();

  const configuredRaw = process.env.PUBLIC_SITE_ORIGIN?.trim();
  if (configuredRaw) {
    configuredRaw
      .split(",")
      .map((entry) => entry.trim().replace(/\/+$/, "").toLowerCase())
      .filter(Boolean)
      .forEach((entry) => allowed.add(entry));
  }

  const publicDomainRaw = (
    process.env.PUBLIC_DOMAIN ||
    process.env.PUBLIC_SITE_HOST ||
    ""
  )
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "");

  if (publicDomainRaw) {
    allowed.add(`https://${publicDomainRaw}`);
    allowed.add(`https://www.${publicDomainRaw}`);
  }

  if (allowed.size === 0) return true;

  const origin = (request.headers.get("origin") ?? "")
    .trim()
    .replace(/\/+$/, "")
    .toLowerCase();
  return Boolean(origin && allowed.has(origin));
}

// =============================================================================
// VALIDACIÓN ZOD
// =============================================================================
const clampedStr = (max: number) =>
  z.string().transform((v) => v.trim().slice(0, max));

const quoteProposalSchema = z.object({
  projectTitle: clampedStr(160).refine((v) => v.length > 0, "Título requerido."),
  category: z.enum([
    "Sistema de negocio",
    "Web editorial",
    "Idea creativa / personal",
  ]),
  summary: clampedStr(1200),
  estimatedDays: clampedStr(80),
  hostingOptions: z
    .array(
      z.object({
        label: clampedStr(140),
        detail: clampedStr(280),
        monthlyText: clampedStr(90),
      })
    )
    .max(6),
  phases: z
    .array(
      z.object({
        name: clampedStr(140),
        detail: clampedStr(320),
        duration: clampedStr(80),
      })
    )
    .max(8),
  inclusions: z.array(clampedStr(260)).max(15),
  exclusions: z.array(clampedStr(260)).max(15),
  modules: z
    .array(
      z.object({
        id: clampedStr(80),
        name: clampedStr(140),
        purpose: clampedStr(420),
        priority: z.enum(["Indispensable", "Opcional"]),
        priceBs: z.number().finite().min(0).max(500000),
        selected: z.boolean(),
      })
    )
    .min(1, "La propuesta debe incluir al menos un módulo.")
    .max(30),
});

const submitPublicQuoteSchema = z.object({
  company_name: z
    .string()
    .trim()
    .min(2, "Ingresa el nombre de tu empresa o negocio.")
    .max(120, "El nombre de la empresa es demasiado largo."),
  contact_name: z
    .string()
    .trim()
    .min(2, "Ingresa tu nombre de contacto.")
    .max(120, "El nombre de contacto es demasiado largo."),
  phone: z
    .string()
    .trim()
    .min(6, "Ingresa un número de WhatsApp o celular válido.")
    .max(32, "Número de teléfono inválido."),
  email: z
    .string()
    .trim()
    .max(160)
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null))
    .refine(
      (v) => v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v),
      "El correo electrónico no tiene un formato válido."
    ),
  notes: z
    .string()
    .trim()
    .max(1000, "El comentario no puede superar 1000 caracteres.")
    .optional()
    .nullable()
    .transform((v) => (v && v.length > 0 ? v : null)),
  selected_package: z
    .enum(PUBLIC_QUOTE_PACKAGES)
    .optional()
    .nullable()
    .transform((v): PublicQuotePackage => v ?? "RECOMENDADA"),
  total_bs: z.number().finite().min(0).max(1_000_000).optional().nullable(),
  quote_data: quoteProposalSchema,
});

function generateProposalCode(): string {
  const year = new Date().getFullYear();
  const num = randomBytes(2).readUInt16BE(0) % 10000;
  return `PROP-${year}-${String(num).padStart(4, "0")}`;
}

export async function POST(request: Request) {
  if (!isAllowedOrigin(request)) {
    return NextResponse.json(
      { ok: false, error: "Origen no autorizado." },
      { status: 403 }
    );
  }

  const ip = extractClientIp(request);
  const limit = checkRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "Alcanzaste el límite temporal de envíos por hora. Intenta de nuevo en unos minutos o escríbenos por WhatsApp.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Formato de solicitud inválido." },
      { status: 400 }
    );
  }

  const parsed = submitPublicQuoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error:
          parsed.error.issues[0]?.message ??
          "Revisa los campos del formulario e inténtalo de nuevo.",
      },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const quoteData: QuoterProposal = {
    ...data.quote_data,
    modules: data.quote_data.modules.map((m) => ({
      ...m,
      priceBs: Math.round(m.priceBs),
    })),
  };

  // Recalcular total en servidor según el paquete elegido para evitar manipulación
  const tiers = computePublicTiers(quoteData.modules);
  const computedTotalBs =
    data.selected_package === "BASICA"
      ? tiers.basicTotal
      : data.selected_package === "COMPLETA"
      ? tiers.completeTotal
      : tiers.recommendedTotal;

  try {
    const supabaseAdmin = createAdminSupabase();

    let lastErrorMessage = "No pudimos guardar tu cotización.";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const proposalCode = generateProposalCode();

      const insertRes = await supabaseAdmin
        .from("public_quotes")
        .insert({
          proposal_code: proposalCode,
          status: "NUEVA",
          company_name: data.company_name,
          contact_name: data.contact_name,
          phone: data.phone,
          email: data.email,
          notes: data.notes,
          selected_package: data.selected_package,
          total_bs: computedTotalBs,
          quote_data: quoteData,
        })
        .select("id, proposal_code")
        .single();

      if (!insertRes.error && insertRes.data) {
        return NextResponse.json(
          {
            ok: true,
            id: insertRes.data.id,
            proposal_code: insertRes.data.proposal_code,
          },
          { status: 201 }
        );
      }

      // Colisión rara de proposal_code UNIQUE -> reintentar con otro código
      if (insertRes.error?.code === "23505") {
        continue;
      }

      lastErrorMessage = insertRes.error?.message || lastErrorMessage;
      break;
    }

    console.error("[api/public/quotes] DB insert error:", lastErrorMessage);
    return NextResponse.json(
      {
        ok: false,
        error:
          "No pudimos registrar tu cotización en este momento. Puedes enviarla directamente por WhatsApp.",
      },
      { status: 500 }
    );
  } catch (err) {
    console.error("[api/public/quotes] Unexpected error:", err);
    return NextResponse.json(
      {
        ok: false,
        error:
          "Error temporal en el servidor al registrar tu cotización. Intenta nuevamente o confírmala por WhatsApp.",
      },
      { status: 500 }
    );
  }
}
