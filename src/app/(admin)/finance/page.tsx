import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { getFinanceWorkspaceDataAction } from "./actions";
import { FinanceWorkspace } from "./_components/FinanceWorkspace";

async function FinancePageContent() {
  await io();
  const result = await getFinanceWorkspaceDataAction();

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
            No pudimos cargar el módulo de Finanzas
          </h1>
          <p className="text-sm text-[#832158]">{result.error}</p>
        </ArchitectPanel>
      </div>
    );
  }

  return <FinanceWorkspace initialData={result.data} />;
}

export default function FinancePage() {
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
          <ArchitectPanel rail="left" className="p-8 text-sm text-[#4B555B]">
            Cargando movimientos de caja, saldos por cobrar y suscripciones...
          </ArchitectPanel>
        </div>
      }
    >
      <FinancePageContent />
    </Suspense>
  );
}
