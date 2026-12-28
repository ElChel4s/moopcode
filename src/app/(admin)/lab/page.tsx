import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { getLabDataAction } from "@/app/(admin)/lab/actions";
import { LabWorkspace } from "./_components/LabWorkspace";

async function LabPageContent() {
  await io();
  const result = await getLabDataAction();

  if (!result.success) {
    if (
      result.error.includes("autenticado") ||
      result.error.includes("Acceso restringido")
    ) {
      redirect("/login");
    }

    return (
      <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
        <ArchitectPanel rail="left" className="p-8 space-y-2">
          <h1 className="text-xl font-semibold text-[#13191B]">
            No pudimos cargar el Laboratorio Modular
          </h1>
          <p className="text-sm text-[#832158]">{result.error}</p>
        </ArchitectPanel>
      </div>
    );
  }

  return (
    <LabWorkspace
      initialModules={result.data.modules}
      initialPlannedModules={result.data.plannedModules}
    />
  );
}

export default function LabPage() {
  return (
    <Suspense
      fallback={
        <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
          <ArchitectPanel rail="left" className="p-8 text-sm text-[#4B555B]">
            Cargando Laboratorio Modular y catálogo de capacidades...
          </ArchitectPanel>
        </div>
      }
    >
      <LabPageContent />
    </Suspense>
  );
}
