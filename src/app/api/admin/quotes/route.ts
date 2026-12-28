import { NextResponse } from "next/server";
import { requireQuoterAdmin } from "@/app/(admin)/quoter/_lib/auth";
import {
  PUBLIC_QUOTE_STATUSES,
  type PublicQuoteStatus,
} from "@/lib/publicQuotesTypes";

export async function GET(request: Request) {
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

  const url = new URL(request.url);
  const rawStatus = url.searchParams.get("status")?.trim().toUpperCase();
  const isSummaryOnly = url.searchParams.get("summary") === "1";

  const statusFilter =
    rawStatus &&
    rawStatus !== "TODAS" &&
    (PUBLIC_QUOTE_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as PublicQuoteStatus)
      : null;

  try {
    const unreadQuery = supabase
      .from("public_quotes")
      .select("id", { count: "exact", head: true })
      .eq("status", "NUEVA");

    if (isSummaryOnly) {
      const unreadRes = await unreadQuery;
      if (unreadRes.error) {
        if (unreadRes.error.code === "42P01") {
          return NextResponse.json({
            ok: true,
            quotes: [],
            unread_count: 0,
            table_missing: true,
          });
        }
        return NextResponse.json(
          { ok: false, error: unreadRes.error.message },
          { status: 500 }
        );
      }
      return NextResponse.json({
        ok: true,
        unread_count: Number(unreadRes.count ?? 0),
      });
    }

    let listQuery = supabase
      .from("public_quotes")
      .select(
        "id, proposal_code, status, company_name, contact_name, phone, email, notes, selected_package, total_bs, quote_data, created_at, updated_at"
      )
      .order("created_at", { ascending: false });

    if (statusFilter) {
      listQuery = listQuery.eq("status", statusFilter);
    }

    const [listRes, unreadRes] = await Promise.all([listQuery, unreadQuery]);

    if (listRes.error) {
      if (listRes.error.code === "42P01") {
        return NextResponse.json({
          ok: true,
          quotes: [],
          unread_count: 0,
          table_missing: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: listRes.error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      quotes: listRes.data ?? [],
      unread_count: Number(unreadRes.count ?? 0),
    });
  } catch (err) {
    console.error("[api/admin/quotes] Error:", err);
    return NextResponse.json(
      { ok: false, error: "No se pudieron cargar las cotizaciones." },
      { status: 500 }
    );
  }
}
