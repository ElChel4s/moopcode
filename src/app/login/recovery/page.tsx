import { Suspense } from "react";
import { MineralWavesBackground } from "@/core/ui/atoms/MineralWavesBackground";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { RecoveryRequestForm } from "@/modules/auth-rbac/ui/RecoveryRequestForm";

export default function RecoveryPage() {
  return (
    <div className="relative flex min-h-screen w-full items-center justify-center bg-[#E6E8E9] px-5 py-12 text-[#13191B]">
      <MineralWavesBackground />
      <main className="relative z-10 flex w-full max-w-md justify-center">
        <Suspense
          fallback={
            <ArchitectPanel rail="left" className="w-full p-8 text-sm text-[#4B555B]">
              Cargando módulo de recuperación...
            </ArchitectPanel>
          }
        >
          <RecoveryRequestForm />
        </Suspense>
      </main>
    </div>
  );
}
