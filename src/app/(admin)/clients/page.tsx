import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { createServerSupabase } from "@/core/supabase/server";
import type { PublicQuoteRecord } from "@/lib/publicQuotesTypes";
import { getClientsOverviewDataAction } from "./actions";
import { ClientsWorkspace } from "./_components/ClientsWorkspace";

interface ClientsPageProps {
  searchParams: Promise<{ tab?: string }>;
}

async function ClientsPageContent({ searchParams }: ClientsPageProps) {
  await io();
  const resolvedParams = await searchParams;
  const initialSection =
    resolvedParams.tab === "quotes" ? "quotes" : "clients";

  const supabase = await createServerSupabase();

  const [result, quotesListRes, unreadQuotesRes] = await Promise.all([
    getClientsOverviewDataAction(),
    supabase
      .from("public_quotes")
      .select(
        "id, proposal_code, status, company_name, contact_name, phone, email, notes, selected_package, total_bs, quote_data, created_at, updated_at"
      )
      .order("created_at", { ascending: false }),
    supabase
      .from("public_quotes")
      .select("id", { count: "exact", head: true })
      .eq("status", "NUEVA"),
  ]);

  if (!result.success) {
    if (
      result.error.includes("Sesión administrativa requerida") ||
      result.error.includes("Identidad no autorizada")
    ) {
      redirect("/login");
    }

    return (
      <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
        <ArchitectPanel rail="left" className="p-8 space-y-2">
          <h1 className="text-xl font-semibold text-[#13191B]">
            No pudimos cargar el módulo de Clientes
          </h1>
          <p className="text-sm text-[#832158]">{result.error}</p>
        </ArchitectPanel>
      </div>
    );
  }

  const quotesTableMissing =
    quotesListRes.error?.code === "42P01" ||
    quotesListRes.error?.code === "PGRST205";

  const initialQuotes =
    !quotesListRes.error && quotesListRes.data
      ? (quotesListRes.data as PublicQuoteRecord[])
      : [];

  const initialUnreadQuotes =
    !unreadQuotesRes.error && unreadQuotesRes.count !== null
      ? Number(unreadQuotesRes.count)
      : initialQuotes.filter((q) => q.status === "NUEVA").length;

  return (
    <ClientsWorkspace
      initialClients={result.data.clients}
      initialProspects={result.data.prospects}
      pendingMigrationNotice={result.data.pendingMigrationNotice}
      initialQuotes={initialQuotes}
      initialUnreadQuotes={initialUnreadQuotes}
      quotesTableMissing={quotesTableMissing}
      initialSection={initialSection}
    />
  );
}

export default function ClientsPage({ searchParams }: ClientsPageProps) {
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
          <ArchitectPanel rail="left" className="p-8 text-sm text-[#4B555B]">
            Cargando cartera de clientes y cotizaciones recibidas...
          </ArchitectPanel>
        </div>
      }
    >
      <ClientsPageContent searchParams={searchParams} />
    </Suspense>
  );
}
