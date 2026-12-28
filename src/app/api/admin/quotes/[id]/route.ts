import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireQuoterAdmin } from "@/app/(admin)/quoter/_lib/auth";
import { PUBLIC_QUOTE_STATUSES } from "@/lib/publicQuotesTypes";

const patchQuoteSchema = z
  .object({
    status: z.enum(PUBLIC_QUOTE_STATUSES).optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .refine(
    (data) => data.status !== undefined || data.notes !== undefined,
    "Envía al menos un campo para actualizar (status o notes)."
  );

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  let supabase;
  try {
    const auth = await requireQuoterAdmin();
    supabase = auth.supabase;
  } catch (authError) {
    const message =
      authError instanceof Error ? authError.message : "Acceso no autorizado.";
    const status = message.includes("Sesión") ? 401 : 403;
    return NextResponse.json({ ok: false, error: message }, { status });
  }

  const { id } = await context.params;
  const idCheck = z.string().uuid("Identificador de cotización inválido.").safeParse(id);
  if (!idCheck.success) {
    return NextResponse.json(
      { ok: false, error: idCheck.error.issues[0]?.message ?? "ID inválido." },
      { status: 400 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Formato JSON inválido." },
      { status: 400 }
    );
  }

  const parsed = patchQuoteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        error:
          parsed.error.issues[0]?.message ?? "Datos de actualización inválidos.",
      },
      { status: 400 }
    );
  }

  const updateFields: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };
  if (parsed.data.status !== undefined) {
    updateFields.status = parsed.data.status;
  }
  if (parsed.data.notes !== undefined) {
    updateFields.notes = parsed.data.notes && parsed.data.notes.length > 0 ? parsed.data.notes : null;
  }

  try {
    const updateRes = await supabase
      .from("public_quotes")
      .update(updateFields)
      .eq("id", idCheck.data)
      .select(
        "id, proposal_code, status, company_name, contact_name, phone, email, notes, selected_package, total_bs, quote_data, created_at, updated_at"
      )
      .maybeSingle();

    if (updateRes.error) {
      return NextResponse.json(
        { ok: false, error: updateRes.error.message },
        { status: 500 }
      );
    }

    if (!updateRes.data) {
      return NextResponse.json(
        { ok: false, error: "Cotización no encontrada." },
        { status: 404 }
      );
    }

    revalidatePath("/clients");
    revalidatePath("/dashboard");
    return NextResponse.json({ ok: true, quote: updateRes.data });
  } catch (err) {
    console.error("[api/admin/quotes/[id]] PATCH error:", err);
    return NextResponse.json(
      { ok: false, error: "No se pudo actualizar la cotización." },
      { status: 500 }
    );
  }
}
