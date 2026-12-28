import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import {
  getQuoterWorkspaceDataAction,
  getUnreadPublicQuotesCountAction,
} from "./actions";
import { QuoterWorkspace } from "./_components/QuoterWorkspace";

async function QuoterPageContent({
  searchParams,
}: {
  searchParams: Promise<{ quoteId?: string }>;
}) {
  await io();
  const [params, result, unreadQuotesCount] = await Promise.all([
    searchParams,
    getQuoterWorkspaceDataAction(),
    getUnreadPublicQuotesCountAction(),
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
            No pudimos cargar el Cotizador IA
          </h1>
          <p className="text-sm text-[#832158]">{result.error}</p>
        </ArchitectPanel>
      </div>
    );
  }

  return (
    <QuoterWorkspace
      key={typeof params.quoteId === "string" ? params.quoteId : "default"}
      initialProposals={result.data.proposals}
      initialActiveConvId={
        typeof params.quoteId === "string" ? params.quoteId : undefined
      }
      unreadQuotesCount={unreadQuotesCount}
      catalogModules={result.data.catalogModules}
      knownClients={result.data.knownClients}
      chatModelName={result.data.chatModelName}
      audioModelName={result.data.audioModelName}
      geminiConfigured={result.data.geminiConfigured}
      pendingMigrationNotice={result.data.pendingMigrationNotice}
    />
  );
}

export default function QuoterPage({
  searchParams,
}: {
  searchParams: Promise<{ quoteId?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
          <ArchitectPanel rail="left" className="p-8 text-sm text-[#4B555B]">
            Cargando memoria de cotizaciones, catálogo y clientes...
          </ArchitectPanel>
        </div>
      }
    >
      <QuoterPageContent searchParams={searchParams} />
    </Suspense>
  );
}
