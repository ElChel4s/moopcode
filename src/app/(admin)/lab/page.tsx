import { readFile } from "node:fs/promises";
import path from "node:path";
import { Suspense } from "react";
import { io } from "next/cache";
import { redirect } from "next/navigation";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { getLabDataAction } from "@/app/(admin)/lab/actions";
import type { TrxSqlBundle } from "@/modules/trx-core/ui";
import { LabWorkspace } from "./_components/LabWorkspace";

async function loadTrxSqlBundle(): Promise<TrxSqlBundle> {
  const baseDir = path.join(
    process.cwd(),
    "src",
    "modules",
    "trx-core",
    "sql"
  );

  const safeRead = async (filename: string): Promise<string> => {
    try {
      return await readFile(path.join(baseDir, filename), "utf8");
    } catch {
      return `-- No se pudo leer src/modules/trx-core/sql/${filename} en este entorno.`;
    }
  };

  const [schema, rpc, rls] = await Promise.all([
    safeRead("001_schema.sql"),
    safeRead("002_rpc.sql"),
    safeRead("003_rls.sql"),
  ]);

  return { schema, rpc, rls };
}

interface LabPageProps {
  searchParams?: Promise<{ module?: string }>;
}

async function LabPageContent({ searchParams }: LabPageProps) {
  await io();
  const [result, trxSqlFiles, resolvedParams] = await Promise.all([
    getLabDataAction(),
    loadTrxSqlBundle(),
    searchParams ? searchParams : Promise.resolve({} as { module?: string }),
  ]);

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
      initialActiveSlug={resolvedParams?.module}
      trxSqlFiles={trxSqlFiles}
    />
  );
}

export default function LabPage({ searchParams }: LabPageProps) {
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
      <LabPageContent searchParams={searchParams} />
    </Suspense>
  );
}
