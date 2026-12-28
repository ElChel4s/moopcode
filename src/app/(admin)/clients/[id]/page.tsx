import { Suspense } from "react";
import { io } from "next/cache";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { getClientDossierAction } from "../actions";
import { ClientsWorkspace } from "../_components/ClientsWorkspace";

interface ClientDossierPageProps {
  params: Promise<{ id: string }>;
}

async function ClientDossierContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await io();
  const { id } = await params;
  const result = await getClientDossierAction(id);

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
            No pudimos cargar el expediente del cliente
          </h1>
          <p className="text-sm text-[#832158]">{result.error}</p>
        </ArchitectPanel>
      </div>
    );
  }

  if (!result.data.client) {
    return (
      <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
        <ArchitectPanel rail="left" className="p-8 space-y-4">
          <h1 className="font-display text-2xl font-semibold text-[#13191B]">
            Expediente no encontrado
          </h1>
          <p className="text-sm text-[#4B555B]">
            El cliente solicitado no existe o ya no forma parte del registro activo.
          </p>
          <Link
            href="/clients"
            className="inline-flex px-4 py-2 text-xs font-semibold bg-[#13191B] text-white btn-asymmetric hover:bg-[#832158]"
          >
            ← Volver a Clientes
          </Link>
        </ArchitectPanel>
      </div>
    );
  }

  return (
    <ClientsWorkspace
      key={id}
      initialDossierClient={result.data.client}
      pendingMigrationNotice={result.data.pendingMigrationNotice}
    />
  );
}

export default function ClientDossierPage({ params }: ClientDossierPageProps) {
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
          <ArchitectPanel rail="left" className="p-8 text-sm text-[#4B555B]">
            Cargando expediente operativo, bóveda cifrada y bitácoras del cliente...
          </ArchitectPanel>
        </div>
      }
    >
      <ClientDossierContent params={params} />
    </Suspense>
  );
}
